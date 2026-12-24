"""Offline Ethernet tests. No physical panel or user configuration is touched."""
import errno
import json
from pathlib import Path
import socket
import sys
import tempfile
import threading
import unittest
from unittest.mock import Mock, patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'host'))
import host_support  # noqa: E402
import panel_ethernet as lan  # noqa: E402
import tesserad as deck  # noqa: E402

NAME = 'tessera-010203040506'
KEY = bytes(range(1, 33))


class EthernetTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name)
        self.panel = Mock(spec=lan.PanelSerial)
        self.panel.transport = 'usb'
        self.panel.info = {'boardId': 'tessera-p4-v3', 'ethernet': {'name': NAME}}
        self.panel.read_lines.return_value = ['AD_ETH OK']
        self.daemon = host_support.test_daemon(port='COM5')
        self.daemon.device_state_path = self.folder / 'deck-device.local.json'

    def test_pair_secret_and_lifecycle(self):
        with patch.object(lan.secrets, 'token_hex', return_value=KEY.hex()), \
             patch.object(lan.secrets_store, 'protect', return_value='$(dpapi:sealed)'), \
             patch.object(lan.secrets_store, 'unprotect', return_value=KEY.hex()):
            lan.configure(self.folder, 'pair', self.panel)
        self.panel.send_line.assert_called_once_with('AD_ETH PAIR ' + KEY.hex())
        self.assertNotIn(KEY.hex(), (self.folder / lan.FILE).read_text())
        self.assertNotIn('sealed', lan.public(self.folder))
        self.assertTrue(lan.public(self.folder)['enabled'])
        lan.configure(self.folder, 'off', self.panel)
        self.assertIsNone(lan.open_paired(self.folder, print))
        lan.configure(self.folder, 'on', self.panel)
        lan.configure(self.folder, 'forget', self.panel)
        self.assertFalse((self.folder / lan.FILE).exists())

    def test_failed_pair_keeps_previous_key_and_never_echoes_the_new_key(self):
        old = dict(name=NAME, sealed='$(keyring:old)', enabled=True)
        lan._save(self.folder, old)
        self.panel.read_lines.return_value = ['AD_ETH INVALID']
        with patch.object(lan, 'IS_LINUX', True), patch.object(lan, 'load') as platform, \
             patch.object(lan.secrets, 'token_hex', return_value=KEY.hex()), \
             patch.object(lan.secrets_store, 'protect', return_value='$(keyring:new)'), \
             patch.object(lan.secrets_store, 'unprotect', return_value=KEY.hex()):
            with self.assertRaises(OSError) as exc:
                lan.configure(self.folder, 'pair', self.panel)
            self.assertNotIn(KEY.hex(), str(exc.exception))
            self.assertEqual(lan.settings(self.folder), old)
            platform.return_value.forget.assert_called_once_with('new')
            self.panel.read_lines.return_value = ['AD_ETH OK']
            lan.configure(self.folder, 'forget', self.panel)
            platform.return_value.forget.assert_called_with('old')
            self.assertFalse(lan.public(self.folder)['paired'])

    def test_changes_require_verified_usb(self):
        self.panel.transport = 'ethernet'
        for action in ('pair', 'on', 'off', 'forget'):
            with self.assertRaises(ValueError):
                lan.configure(self.folder, action, self.panel)
        self.panel.send_line.assert_not_called()

    def test_editor_refuses_lan_firmware_install_and_invalid_override_without_stopping_host(self):
        from tessera_app import Editor
        path = self.folder / 'profiles.json'
        path.write_text('{}')
        controller = Mock()
        editor = Editor(path, controller, dashboard=lambda: {'device': {'transport': 'ethernet', 'connected': True}})
        with self.assertRaisesRegex(ValueError, 'USB'):
            editor.command('firmware-install', {'package': 'unused.zip'})
        with self.assertRaisesRegex(ValueError, 'IPv4'):
            editor.command('ethernet', {'action': 'address', 'manual': '8.8.8.8'})
        controller.stop.assert_not_called()

    def test_only_local_address(self):
        for addr in ('127.0.0.1', '8.8.8.8', 'evil.invalid', '0.0.0.0', '239.0.0.1', '::', '192.168.10.2:53',
                     '192.0.2.3', '198.51.100.10', '169.254.1.1'):
            with self.assertRaises(ValueError):
                lan.address(addr)
        self.assertEqual('192.168.10.2', lan.address(' 192.168.10.2 '))
        self.assertEqual('', lan.address(''))

    def test_usb_wins_lan_takes_over_then_usb_returns(self):
        daemon = self.daemon
        daemon.panel_factory = Mock(return_value=self.panel)
        daemon.device_state_path.write_text(json.dumps({'serial': 'test'}))
        with patch.object(deck, '_installed_ports', return_value={'COM5': 'test'}), \
             patch.object(deck, 'candidate_ports', return_value=['COM5']) as ports, \
             patch.object(lan, 'open_paired', return_value=(Mock(transport='ethernet'), 'LAN test')) as network:
            self.assertEqual(daemon.open_panel(), (self.panel, 'COM5'))
            network.assert_not_called()
            ports.return_value = []
            daemon.panel, daemon.port = daemon.open_panel()
            network.assert_called_once()
            self.assertEqual(daemon.usb_returned(), (self.panel, 'COM5'))
            with patch.object(deck, '_installed_ports', return_value={'COM5': 'another'}):
                self.assertIsNone(daemon.usb_returned())

    def test_busy_or_denied_usb_keeps_lan_until_one_verified_handoff(self):
        d = self.daemon
        d.device_state_path.write_text(json.dumps({'serial': 'test'}))
        network = d.panel = Mock(transport='ethernet', info={})
        d.panel_factory = Mock(side_effect=[OSError(errno.EBUSY, 'busy'), PermissionError(errno.EACCES, 'denied'),
                                            self.panel])
        with patch.object(deck, '_installed_ports', return_value={'COM4': 'other', 'COM5': 'test'}), \
                patch.object(deck, 'pinned_port', return_value=None), patch.object(lan, 'open_paired') as paired:
            for _ in range(2):
                self.assertIsNone(d.usb_returned())
                self.assertIs(d.panel, network)
                self.assertFalse(d.connection_failed.is_set())
                network.close.assert_not_called()
            # Run one iteration of the real handoff. Opening the port twice would lose the verified handle.
            d.worker_loop = d.reader_loop = d.heartbeat_loop = Mock()
            d.pc.start = d.pc.stop = d.log = d.publish_runtime = Mock()
            d.agent_scan_at = d.stats_scan_at = float('inf')
            d.fire_trigger = lambda when: d.stop.set()
            with patch.object(deck, '__file__', str(self.folder / 'tesserad.py')), patch.object(deck, 'ControlServer'), \
                    patch.object(deck, 'PluginManager'), patch.object(deck, 'remember_port'):
                d.run()
            self.assertIs(d.panel, self.panel)
            self.assertEqual(d.port, 'COM5')
            self.assertFalse(d.connection_failed.is_set())
            self.panel.push_buttons.assert_called_once()
            self.assertEqual([call.args[0] for call in d.panel_factory.call_args_list], ['COM5'] * 3)
            network.close.assert_called_once()
            paired.assert_not_called()

    def test_pinned_usb_link_skips_incompatible_board_until_replug(self):
        d = self.daemon
        d.panel = Mock(transport='ethernet')
        d.panel_factory = Mock(side_effect=[deck.DeviceRejected('wrong board', kind='board'), self.panel])
        link = '/dev/serial/by-id/panel'
        with patch.object(deck, 'pinned_port', return_value=link), patch.object(deck, 'device_name', return_value='/dev/ttyUSB0'), \
                patch.object(deck, '_installed_ports', return_value={'/dev/ttyUSB0': 'other'}) as ports:
            self.assertIsNone(d.usb_returned())
            self.assertIsNone(d.usb_returned())
            d.panel_factory.assert_called_once_with(link, d.log)
            ports.return_value = {'/dev/ttyUSB0': 'test'}
            self.assertEqual(d.usb_returned(), (self.panel, link))

    def test_usb_and_ethernet_failures_are_reported_together(self):
        d = self.daemon
        d.panel_factory = Mock(side_effect=OSError(errno.EBUSY, 'busy'))
        for error in (OSError('Ethernet: timeout'), ValueError('invalid IPv4 address')):
            with self.subTest(error=error), patch.object(deck, '_installed_ports', return_value={'COM5': 'test'}), \
                    patch.object(deck, 'pinned_port', return_value='COM5'), patch.object(lan, 'open_paired', side_effect=error):
                with self.assertRaises(OSError) as raised:
                    d.open_panel()
                self.assertIn('COM5 is in use', str(raised.exception))
                self.assertIn(str(error), str(raised.exception))

    def test_switch_drops_stale_events_and_preserves_usb_id(self):
        self.daemon.device_state_path.write_text(json.dumps({'serial': 'test'}))
        self.daemon.pending_single[('a','b',1)] = (20, 1)
        for job in [('press', 1), ('single-due', ('a','b',1), 20), ('rail', 1), ('fader', 'a', 1)]:
            self.daemon.enqueue(job)
        with patch.object(deck, 'remember_port') as remember:
            self.daemon.take_link(Mock(info={}, transport='ethernet'), 'LAN test')
            remember.assert_not_called()
        self.assertFalse(self.daemon.pending_single)
        self.assertTrue(self.daemon.jobs.empty())

    def test_usb_learns_only_paired_dhcp_address_without_overwriting_override(self):
        lan._save(self.folder, dict(enabled=True, name=NAME, sealed='$(dpapi:sealed)', manual='192.168.1.30'))
        eth = dict(enabled=True, paired=True, name=NAME, ip='192.168.1.31')
        for change in (dict(name='tessera-123456abcdef'), dict(paired=False), dict(ip='127.0.0.1')):
            lan.remember_usb_address(self.folder, eth | change)
            self.assertEqual(lan.public(self.folder)['last'], '')
        self.panel.info['ethernet'] = eth
        with patch.object(deck, 'remember_port'):
            self.daemon.take_link(self.panel, 'COM5')
        self.assertEqual(lan.public(self.folder)['last'], '192.168.1.31')
        self.daemon.receive_event(self.panel, dict(type='info', ethernet=eth | dict(ip='192.168.1.32')))
        self.assertEqual(lan.public(self.folder)['last'], '192.168.1.32')
        self.assertEqual(lan.public(self.folder)['manual'], '192.168.1.30')

    def test_same_press_does_not_run_on_both_links_and_new_boot_resets_counter(self):
        d = self.daemon
        other = Mock(info=dict(bootId='A'), transport='ethernet')
        self.panel.info['bootId'] = 'A'
        event = dict(type='deck_event', id=12, button=2)
        with patch.object(deck, 'remember_port'):
            d.take_link(self.panel, 'COM5')
        d.receive_event(self.panel, event)
        first = d.jobs.get_nowait()
        self.assertIs(first.panel, self.panel)
        d.jobs.task_done()
        d.take_link(other, 'LAN test')
        d.receive_event(other, event)
        self.assertTrue(d.jobs.empty())
        # The worker may already have taken a job out of the queue just before USB went away.
        d.jobs.put_nowait(first)
        d.handle_job = Mock(side_effect=lambda job: d.stop.set())
        d.receive_event(other, event | dict(id=13))
        worker = threading.Thread(target=d.worker_loop, daemon=True)
        worker.start()
        self.assertTrue(d.stop.wait(2))
        worker.join(1)
        d.handle_job.assert_called_once()
        self.assertIs(d.handle_job.call_args.args[0].panel, other)
        fresh = Mock(info=dict(bootId='B'), transport='ethernet')
        d.take_link(fresh, 'LAN test')
        d.receive_event(fresh, event | dict(id=1))
        self.assertEqual(d.jobs.get_nowait()[0], 'press')

    def test_discovery_asks_for_multicast_replies_and_checks_service(self):
        import zeroconf
        with patch.object(zeroconf, 'Zeroconf') as service:
            lookup = service.return_value.__enter__.return_value.get_service_info
            lookup.return_value.port = lan.PORT
            lookup.return_value.parsed_addresses.return_value = ['127.0.0.1', '192.168.10.32']
            self.assertEqual(lan.discover(NAME), '192.168.10.32')
            lookup.assert_called_once_with(lan.SERVICE, NAME + '.' + lan.SERVICE, timeout=1300,
                                           question_type=zeroconf.DNSQuestionType.QM)
            lookup.return_value.port = 80
            self.assertEqual(lan.discover(NAME), '')

    def test_manual_override_and_dhcp_rediscovery(self):
        lan._save(self.folder, dict(enabled=True, name=NAME, sealed='$(dpapi:sealed)', last='192.168.1.1'))
        p = Mock()
        p.ser.port = 'LAN test'
        with patch.object(lan.secrets_store, 'unprotect', return_value=KEY.hex()), \
             patch.object(lan, 'connect', side_effect=[OSError('old address'), p, p]) as dial, \
             patch.object(lan, 'discover', return_value='192.168.1.2') as discover:
            self.assertEqual(lan.open_paired(self.folder, print)[0], p)
            self.assertEqual(lan.public(self.folder)['last'], '192.168.1.2')
            lan.configure(self.folder, 'address', manual='192.168.1.3')
            self.assertEqual(lan.open_paired(self.folder, print)[0], p)
            discover.assert_called_once_with(NAME)
            self.assertEqual(dial.call_args.args[0], '192.168.1.3')

    def test_encrypted_connection_fragmented_replies_and_protected_commands(self):
        from noise.connection import NoiseConnection
        server = socket.socket()
        self.addCleanup(server.close)
        server.bind(('127.0.0.1', 0))
        server.listen(1)
        server.settimeout(4)
        transcript = []

        def responder():
            with server.accept()[0] as s:
                s.settimeout(4)
                def receive():
                    data = bytearray()
                    while len(data) < 2 or len(data) < int.from_bytes(data[:2], 'big') + 2:
                        part = s.recv(1)
                        if not part:
                            raise EOFError
                        data.extend(part)
                    return bytes(data[2:])

                def send(data):
                    s.sendall(len(data).to_bytes(2, 'big')[:1])
                    s.sendall(len(data).to_bytes(2, 'big')[1:] + data)

                n = NoiseConnection.from_name(lan.PROTOCOL)
                n.set_as_responder()
                n.set_psks(KEY)
                n.set_prologue(lan.DOMAIN)
                n.start_handshake()
                n.read_message(receive())
                send(n.write_message())
                transcript.append(n.decrypt(receive()))
                send(n.encrypt(json.dumps(self.panel.info | {'type': 'info', 'protocol': 4}).encode()))
                transcript.append(n.decrypt(receive()))
                send(n.encrypt(b'AD_PONG'))

        worker = threading.Thread(target=responder, daemon=True)
        worker.start()
        p = lan.connect('127.0.0.1', KEY, NAME, print, port=server.getsockname()[1])
        self.addCleanup(p.close)
        self.assertEqual(p.transport, 'ethernet')
        for command in ('AD_PRESS 1', 'AD_OTA_BEGIN 1 x', 'AD_ETH OFF', 'AD_PING\nAD_PRESS 1'):
            with self.assertRaises(ValueError):
                p.send_line(command)
        p.send_line('AD_PING')
        self.assertEqual(p.read_lines(), ['AD_PONG'])
        worker.join(4)
        self.assertEqual(transcript, [b'{"cmd":"get_info"}', b'AD_PING'])
