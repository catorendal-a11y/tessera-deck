"""Run against the native firmware peer on Linux. No real actions or network listeners."""
import contextlib
import json
from pathlib import Path
import socket
import subprocess
import sys
import time

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'host'))
from panel_ethernet import NoiseStream, PanelSerial  # noqa: E402

KEY = bytes(range(1, 33))


@contextlib.contextmanager
def peer():
    with contextlib.ExitStack() as stack:
        host, child = socket.socketpair()
        stack.enter_context(host)
        stack.enter_context(child)
        proc = subprocess.Popen([sys.argv[1], str(child.fileno())], pass_fds=(child.fileno(),))
        child.close()
        host.settimeout(.2)
        try:
            yield host
        finally:
            host.close()
            assert proc.wait(timeout=6) == 0


def read(panel):
    end = time.monotonic() + 3
    while time.monotonic() < end:
        lines = panel.read_lines()
        if lines:
            return lines[0]
    raise AssertionError('no reply')


def main():
    for _ in range(2):
        with peer() as host:
            stream = NoiseStream(host, 'test', KEY)
            panel = PanelSerial('test', print, stream=stream)
            assert panel.info['protocol'] == 4
            for line, reply in [('AD_PING', 'AD_PONG'), ('AD_CFG_END', 'AD_CFG_END OK 18'),
                                ('AD_CONTEXT {"profile":"✨"}', None), ('X'*1099, None)]:
                panel.send_line(line)
                assert read(panel) == (reply or line)
            panel.send_line('AD_VIEW keys')
            assert json.loads(read(panel))['button'] == 2
            # One record deliberately split at every byte.
            pkt = stream.noise.encrypt(b'AD_PING')
            for n in len(pkt).to_bytes(2, 'big') + pkt:
                host.sendall(bytes([n]))
            assert read(panel) == 'AD_PONG'
            stream._send(pkt)  # replayed ciphertext is not a second press
            assert host.recv(16) == b''
    with peer() as host:
        try:
            NoiseStream(host, 'test', KEY[::-1])
        except OSError:
            pass
        else:
            raise AssertionError('wrong PSK accepted')
    for command in [b'AD_ETH FORGET', b'AD_OTA_BEGIN 1 x', b'AD_PRESS 2', b'AD_PING\nAD_PRESS 2', b'x'*1100]:
        with peer() as host:
            stream = NoiseStream(host, 'test', KEY)
            panel = PanelSerial('test', print, stream=stream)
            stream._send(stream.noise.encrypt(command))
            try:
                assert host.recv(16) == b''
            except ConnectionResetError:
                pass
    with peer() as host:
        host.sendall(b'\xff\xff')
        assert host.recv(16) == b''
    print('PASS: C++ firmware <-> Python host, Noise, framing, reconnect, event, wrong key, replay and USB-only commands')


if __name__ == '__main__':
    main()
