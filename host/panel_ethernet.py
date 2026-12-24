"""USB-provisioned LAN link. Discovery provides an address, never identity.

The editor calls configure() only while it owns the USB port. The daemon owns
the active link. Only this module opens outbound panel sockets.
"""
from __future__ import annotations

import ipaddress
import json
from pathlib import Path
import re
import secrets
import socket
import struct
import time

from config_store import write_atomic
from panel_serial import PanelSerial, DeviceRejected
from platform_support import IS_LINUX, load
import secrets_store

PORT = 47631
LAN_RANGES = tuple(map(ipaddress.IPv4Network, ('10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16')))
NAME = re.compile(r'tessera-[0-9a-f]{12}')
SERVICE = '_tessera._tcp.local.'
FILE = 'deck-ethernet.local.json'
DOMAIN = b'Tessera/LAN/1'
PROTOCOL = b'Noise_NNpsk0_25519_ChaChaPoly_SHA256'


def address(text):
    if not isinstance(text, str):
        raise ValueError('Enter an IPv4 address or leave it blank for automatic discovery.')
    if not text.strip():
        return ''
    try:
        ip = ipaddress.IPv4Address(text.strip())
    except ValueError:
        ip = None
    if ip is None or not any(ip in block for block in LAN_RANGES):
        raise ValueError('Enter a local IPv4 address such as 192.168.1.25.')
    return str(ip)


def settings(folder):
    try:
        cfg = json.loads((Path(folder) / FILE).read_text(encoding='utf-8'))
    except FileNotFoundError:
        return {}
    except (ValueError, OSError) as exc:
        raise OSError('Ethernet settings unreadable. Pair again using USB.') from exc
    if not isinstance(cfg, dict) or not NAME.fullmatch(str(cfg.get('name', ''))) or not secrets_store.is_sealed(cfg.get('sealed')):
        raise OSError('Invalid Ethernet pairing. Pair again using USB.')
    return cfg


def public(folder):
    cfg = settings(folder)
    return dict(paired=bool(cfg), enabled=bool(cfg.get('enabled')), name=cfg.get('name', ''),
                manual=cfg.get('manual', ''), last=cfg.get('last', ''))


def _save(folder, cfg):
    write_atomic(Path(folder) / FILE, json.dumps(cfg).encode('utf-8'))


def _discard_secret(cfg):
    # DPAPI stores the ciphertext in the settings file. A keyring stores a separate entry.
    sealed = cfg.get('sealed', '')
    if IS_LINUX and sealed.startswith(secrets_store.KEYRING_PREFIX):
        load('secrets').forget(sealed[len(secrets_store.KEYRING_PREFIX):-1])


def remember_usb_address(folder, eth):
    """Remember this panel's DHCP address even on a LAN that filters multicast."""
    if not isinstance(eth, dict) or not eth.get('ip') or not eth.get('enabled') or not eth.get('paired'):
        return
    try:
        ip = address(eth['ip'])
        cfg = settings(folder)
        if ip and cfg.get('enabled') and cfg['name'] == eth.get('name') and cfg.get('last') != ip:
            _save(folder, dict(cfg, last=ip))
    except (ValueError, OSError):
        pass  # a cache miss must never interrupt the wired USB session


def configure(folder, action, panel=None, manual=''):
    """No plaintext credential passes through editor JSON, profiles, API or logs."""
    try:
        cfg = settings(folder)
    except OSError:
        if action != 'pair':
            raise
        cfg = {}  # allow trusted USB to replace an unreadable local pairing
    if action == 'address':
        if not cfg:
            raise ValueError('Pair the panel over USB first.')
        cfg['manual'] = address(manual)
        _save(folder, cfg)
        return
    if action not in ('pair', 'on', 'off', 'forget') or not isinstance(panel, PanelSerial) or panel.transport != 'usb':
        raise ValueError('Connect the panel by USB to change pairing or Ethernet power.')
    eth = panel.info.get('ethernet') or {}
    name = eth.get('name', '')
    if not isinstance(name, str) or not NAME.fullmatch(name) or panel.info.get('boardId') != 'tessera-p4-v3':
        raise ValueError('The connected panel needs the GUITION v3 Ethernet firmware.')
    if action == 'pair':
        from noise.connection import NoiseConnection  # noqa: F401
        key = secrets.token_hex(32)
        new = dict(name=name, sealed=secrets_store.protect(key), enabled=True, manual='', last='')
        try:
            if not secrets_store.is_sealed(new['sealed']) or secrets_store.unprotect(new['sealed']) != key:
                raise OSError('Unlock your credential store before pairing.')
            _usb_command(panel, 'PAIR ' + key)
            _save(folder, new)
        except Exception:
            _discard_secret(new)
            raise
        _discard_secret(cfg)
        remember_usb_address(folder, eth)
        return
    if cfg and name != cfg['name']:
        raise ValueError('Connect the previously paired panel by USB.')
    if action == 'on' and not cfg:
        raise ValueError('Pair the panel over USB first.')
    _usb_command(panel, action.upper())
    if action == 'forget':
        (Path(folder) / FILE).unlink(missing_ok=True)
        _discard_secret(cfg)
    elif cfg:
        _save(folder, dict(cfg, enabled=action == 'on'))


def _usb_command(panel, command):
    # Do not use expect(): its timeout text includes arguments.
    panel.send_line('AD_ETH ' + command)
    end = time.monotonic() + 4
    while time.monotonic() < end:
        for response in panel.read_lines():
            if response == 'AD_ETH OK':
                return
            if response.startswith('AD_ETH '):
                raise OSError('Panel could not save the Ethernet change. Check pairing over USB.')
    raise TimeoutError('No Ethernet acknowledgement. Reconnect USB and pair again.')


def discover(name):
    """Ask only for the paired service instance. Do not enumerate the network."""
    from zeroconf import DNSQuestionType, IPVersion, Zeroconf
    with Zeroconf(ip_version=IPVersion.V4Only) as zc:
        # Windows can route unicast replies to another program sharing UDP 5353.
        answer = zc.get_service_info(SERVICE, name + '.' + SERVICE, timeout=1300,
                                     question_type=DNSQuestionType.QM)
        if answer and answer.port == PORT:
            for ip in answer.parsed_addresses(IPVersion.V4Only):
                try:
                    return address(ip)
                except ValueError:
                    continue
    return ''


class NoiseStream:
    """Single reader, serialized writers. Preserve fragmented records across timeouts."""

    def __init__(self, sock, ip, key):
        from noise.connection import NoiseConnection
        self.sock, self.port = sock, 'LAN ' + ip
        self.buffer = bytearray()
        self.plain = bytearray()
        self.noise = NoiseConnection.from_name(PROTOCOL)
        self.noise.set_as_initiator()
        self.noise.set_psks(key)
        self.noise.set_prologue(DOMAIN)
        self.noise.start_handshake()
        self._send(self.noise.write_message())
        deadline = time.monotonic() + 2.5
        while time.monotonic() < deadline:
            reply = self._record(48, 48, deadline)
            if reply is not None:
                try:
                    self.noise.read_message(reply)
                except Exception:
                    raise OSError('Ethernet authentication failed. Pair over USB.') from None
                self.last_rx = time.monotonic()
                return
        raise TimeoutError('Ethernet handshake timed out')

    def _send(self, payload):
        self.sock.sendall(struct.pack('>H', len(payload)) + payload)

    def _record(self, minimum, maximum, deadline):
        while time.monotonic() < deadline:
            if len(self.buffer) >= 2:
                n = int.from_bytes(self.buffer[:2], 'big')
                if not minimum <= n <= maximum:
                    raise OSError('Invalid encrypted record length')
                if len(self.buffer) >= n + 2:
                    data = bytes(self.buffer[2:n+2])
                    del self.buffer[:n+2]
                    return data
            try:
                chunk = self.sock.recv(4096)
            except TimeoutError:
                return None
            if not chunk:
                raise OSError('Ethernet connection closed')
            self.buffer.extend(chunk)
        raise TimeoutError('Incomplete Ethernet record')

    def write(self, data):
        if not data.endswith(b'\n') or len(data) > 1100 or any(c in data[:-1] for c in (0, 10, 13)):
            raise ValueError('Invalid Ethernet command')
        if data.startswith((b'AD_ETH', b'AD_OTA_', b'AD_PRESS', b'FQ_')):
            raise ValueError('This command requires USB.')
        self._send(self.noise.encrypt(data[:-1]))
        return len(data)

    def read(self, size):
        if not self.plain:
            if time.monotonic() - self.last_rx > 5:
                raise TimeoutError('Ethernet heartbeat lost')
            packet = self._record(17, 1552, self.last_rx + 5)
            if packet is None:
                return b''
            try:
                message = self.noise.decrypt(packet)
            except Exception:
                raise OSError('Invalid encrypted reply') from None
            if any(c in message for c in (0, 10, 13)):
                raise OSError('Invalid panel reply')
            self.plain.extend(message + b'\n')
            self.last_rx = time.monotonic()
        result = bytes(self.plain[:size])
        del self.plain[:size]
        return result

    @property
    def in_waiting(self):
        return len(self.plain) or 1537

    def reset_input_buffer(self):
        self.plain.clear()

    def flush(self):
        pass  # TCP sendall already owns the complete record

    def close(self):
        self.sock.close()


def connect(ip, key, name, log, *, port=PORT):
    sock = socket.create_connection((ip, port), timeout=1.2)
    try:
        sock.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        sock.settimeout(.2)
        stream = NoiseStream(sock, ip, key)
        panel = PanelSerial(stream.port, log, stream=stream)
        if (panel.info.get('ethernet') or {}).get('name') != name or panel.info.get('boardId') != 'tessera-p4-v3':
            raise DeviceRejected('The responding panel is not the paired device.')
        return panel
    except BaseException:
        sock.close()
        raise


def open_paired(folder, log):
    cfg = settings(folder)
    if not cfg.get('enabled'):
        return None
    value = secrets_store.unprotect(cfg['sealed'])
    if not re.fullmatch('[a-f0-9]{64}', value or ''):
        raise OSError('Ethernet pairing locked. Unlock the credential store or pair again over USB.')
    manual = address(cfg.get('manual', ''))
    try:
        previous = address(cfg.get('last', ''))
    except ValueError:
        previous = ''  # a stale cache entry must not block discovery or a valid override
    last_error = None
    for attempt in range(2):
        try:
            ip = (manual or previous) if attempt == 0 else discover(cfg['name'])
            if ip:
                panel = connect(ip, bytes.fromhex(value), cfg['name'], log)
                if not manual and ip != previous:
                    try:
                        _save(folder, dict(cfg, last=ip))
                    except OSError:
                        log('Could not cache the Ethernet address')
                return panel, panel.ser.port
        except (OSError, ValueError, ImportError) as exc:
            last_error = exc
        if manual:
            break
    raise OSError('Ethernet: ' + (str(last_error) if last_error else 'paired panel not found. Check cable or set its IP.'))
