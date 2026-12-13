"""Request a one-off panel microphone test. The touchscreen authorizes capture."""
from __future__ import annotations

import argparse
from array import array
import io
import math
from pathlib import Path
import secrets
import sys
import time
import wave

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'host'))

RATE = 16000
FRAMES = 500
SAMPLES = 320
SIZE = 2 * SAMPLES


class USB:
    def __init__(self, port):
        from panel_serial import PanelSerial
        self.panel = PanelSerial(port, lambda _: None)
        if self.panel.info.get('boardId') != 'tessera-p4-v3' or self.panel.info.get('micTest') != 1:
            self.close()
            raise ValueError('This panel needs the GUITION v3 microphone test firmware.')

    def ask(self, line, index=None):
        self.panel.send_line(line)
        deadline = time.monotonic() + 1.5
        while time.monotonic() < deadline:
            for reply in self.panel.read_lines():
                if reply.startswith('AD_MIC '):
                    return parse(reply, index)
        raise TimeoutError('No microphone response. Check USB and try again.')

    def close(self):
        self.panel.close()


def parse(reply, index=None):
    if not reply.startswith('AD_MIC '):
        raise ValueError('Unexpected microphone response.')
    result = reply[7:]
    if result in ('INVALID', 'CLOSED', 'BUSY', 'LOCKED'):
        raise ValueError({
            'CLOSED': 'Cancelled or timed out. No clip saved.',
            'BUSY': 'Another test is in progress.',
            'LOCKED': 'Wake and unlock the panel, then try again.',
            'INVALID': 'Invalid microphone request.',
        }[result])
    if index is None:
        return result
    expected = f'DATA {index} '
    if not result.startswith(expected) or len(result) != len(expected) + 2 * SIZE:
        raise ValueError('Incomplete or out-of-order microphone data.')
    return bytes.fromhex(result[len(expected):])


def capture(link, progress=print):
    ticket = secrets.token_hex(8)
    prefix = f'AD_MIC {ticket} '
    pcm = bytearray()
    try:
        if link.ask(prefix + 'ARM') != 'WAIT':
            raise ValueError('The microphone did not enter the confirmation screen.')
        progress('On Tessera, tap Record 10 seconds. Only the panel microphone will be used.')
        end = time.monotonic() + 60
        while time.monotonic() < end:
            time.sleep(.12)
            status = link.ask(prefix + 'POLL')
            if status == 'WAIT':
                continue
            phase, count, peak, clipped, overruns = status.split()
            count, peak, clipped, overruns = map(int, (count, peak, clipped, overruns))
            if not (0 <= count <= FRAMES * SAMPLES and 0 <= peak <= 32768 and 0 <= clipped <= count):
                raise ValueError('Invalid microphone statistics.')
            if phase == 'ERROR' or overruns:
                raise ValueError(f'Capture failed after {count} samples with {overruns} overruns. No clip saved.')
            if phase == 'READY' and count == FRAMES * SAMPLES:
                break
            if phase != 'REC':
                raise ValueError('The panel did not finish a complete recording.')
            bars = int(24 * math.sqrt(peak / 32768))
            progress(f'Recording {count / RATE:4.1f} / 10 s  [{"#" * bars:<24}]  Clips {clipped}')
        else:
            raise TimeoutError('Test expired. Start again.')
        progress('Microphone off. Receiving the clip...')
        expected_clips = clipped
        for seq in range(FRAMES):
            data = link.ask(prefix + f'READ {seq}', seq)
            if not isinstance(data, bytes) or len(data) != SIZE:
                raise ValueError('Invalid sample frame. No clip saved.')
            pcm.extend(data)
            if (seq + 1) % 50 == 0:
                progress(f'Receiving clip  {(seq + 1) * 100 // FRAMES}%')
        result = analyse(pcm)
        if result['clipped'] != expected_clips:
            raise ValueError('Clip statistics do not match the panel. Discarding the transfer.')
        return pcm, result
    except BaseException:
        pcm.clear()
        raise
    finally:
        try:
            link.ask(prefix + 'STOP')
        except (OSError, ValueError):
            pass  # The panel already cleared its buffer on the final block or cancellation.


def analyse(pcm):
    if len(pcm) != RATE * 10 * 2:
        raise ValueError('Expected exactly ten seconds of 16 kHz mono PCM.')
    samples = array('h', pcm)
    if sys.byteorder != 'little':
        samples.byteswap()
    peak = max(map(abs, samples))
    mean = sum(samples) / len(samples)
    rms = math.sqrt(sum((s - mean) ** 2 for s in samples) / len(samples))
    clipped = sum(abs(s) >= 32767 for s in samples)
    warning = ''
    if not peak or not rms:
        warning = 'No varying audio signal. Check the codec and microphone.'
    elif rms < 32:
        warning = 'Very quiet recording. Repeat while speaking at normal desk distance.'
    elif clipped >= len(samples) // 100:
        warning = 'Frequent clipping. Try a lower gain or speak farther away.'
    return dict(samples=len(samples), peak=peak, rms=round(rms, 1), clipped=clipped, warning=warning)


def wav_bytes(pcm):
    result = io.BytesIO()
    with wave.open(result, 'wb') as out:
        out.setparams((1, 2, RATE, 0, 'NONE', 'not compressed'))
        out.writeframes(pcm)
    return result.getvalue()


def progress(text):
    print('\r' + text.ljust(87), end='', flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', required=True, help='USB serial port, e.g. COM5. Quit the tray host first.')
    parser.add_argument('--save', type=Path, help='Optional new WAV file. No recording is saved by default.')
    parser.add_argument('--play', action='store_true', help='Play the finished clip on Windows.')
    args = parser.parse_args()
    if args.save and (args.save.suffix.lower() != '.wav' or args.save.exists()):
        parser.error('Choose a new .wav file. Existing files are never replaced.')
    if args.play and sys.platform != 'win32':
        parser.error('Use --save on this system and play the WAV in your audio player.')
    try:
        link = USB(args.port)
        try:
            pcm, stats = capture(link, progress)
        finally:
            link.close()
        print(f"\n{stats['samples']:,} samples at {RATE:,} Hz. Peak {stats['peak']}/32768. "
              f"RMS {stats['rms']}. Clipped {stats['clipped']}. Overruns 0.")
        if stats['warning']:
            print(stats['warning'])
        if args.save:
            with args.save.open('xb') as f:
                f.write(wav_bytes(pcm))
            print(f'Saved {args.save}')
        if args.play:
            import winsound
            print('Playing the test clip on the current Windows output.')
            winsound.PlaySound(wav_bytes(pcm), winsound.SND_MEMORY)
        if not args.save:
            print('Finished. No file was saved.')
        return 0
    except KeyboardInterrupt:
        print('\nTest cancelled.')
        return 130
    except (OSError, ValueError, ImportError, RuntimeError) as exc:
        print(f'\nMicrophone test stopped. {exc}', file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
