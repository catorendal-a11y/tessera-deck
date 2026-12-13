"""Synthetic panel replies only. No sound device, personal data or network access."""
from array import array
import io
from pathlib import Path
import sys
import unittest
from unittest.mock import patch
import wave

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
import microphone as mic  # noqa: E402


class Receiver:
    def __init__(self):
        self.commands = []
        self.pending = iter(['WAIT', 'REC 320 100 0 0', 'READY 160000 100 0 0'])

    def ask(self, line, index=None):
        label, token, op = line.split(' ', 2)
        assert label == 'AD_MIC' and len(token) == 16
        self.commands.append(op)
        if op == 'ARM':
            return 'WAIT'
        if op == 'POLL':
            return next(self.pending)
        if op == 'STOP':
            raise ValueError('CLOSED')
        assert op == f'READ {index}'
        return mic.parse(f'AD_MIC DATA {index} ' + '64009cff' * 160, index)


class MicrophoneTests(unittest.TestCase):
    def setUp(self):
        self.link = Receiver()
        pause = patch.object(mic.time, 'sleep')
        pause.start()
        self.addCleanup(pause.stop)

    def test_exact_capture_and_local_wav(self):
        pcm, report = mic.capture(self.link, lambda _: None)
        self.assertEqual(self.link.commands[:5], ['ARM', 'POLL', 'POLL', 'POLL', 'READ 0'])
        self.assertEqual(self.link.commands[-2:], ['READ 499', 'STOP'])
        self.assertEqual(report, dict(samples=160000, peak=100, rms=100, clipped=0, warning=''))
        with wave.open(io.BytesIO(mic.wav_bytes(pcm))) as f:
            self.assertEqual((f.getnframes(), f.getframerate(), f.getnchannels(), f.getsampwidth()),
                             (160000, 16000, 1, 2))
            self.assertEqual(f.readframes(160000), pcm)

    def test_cancel_overrun_and_truncated_recordings_fail_closed(self):
        for result in ('CLOSED', 'ERROR 320 10 0 1', 'READY 99 10 0 0', 'READY 160000 0 0 1'):
            receiver = Receiver()
            receiver.pending = iter([result])
            with self.assertRaises(ValueError):
                mic.capture(receiver, lambda _: None)
            self.assertEqual(receiver.commands, ['ARM', 'POLL', 'STOP'])

    def test_bad_sequence_and_invalid_hex(self):
        for text in ('AD_MIC DATA 4 ' + '00' * 640, 'AD_MIC DATA 0 ff', 'AD_MIC DATA 0 ' + 'zz' * 640):
            with self.assertRaises(ValueError):
                mic.parse(text, 0)
        with self.assertRaises(ValueError):
            mic.analyse(b'\x00' * 2)

    def test_link_loss_drops_partial_clip(self):
        ask = self.link.ask

        def interrupted(line, index=None):
            if index == 23:
                raise OSError('link lost')
            return ask(line, index)
        self.link.ask = interrupted
        with self.assertRaisesRegex(OSError, 'link lost'):
            mic.capture(self.link, lambda _: None)
        self.assertEqual(self.link.commands[-1], 'STOP')

    def test_silence_dc_and_clipping(self):
        self.assertIn('No varying', mic.analyse(bytes(320000))['warning'])
        self.assertIn('No varying', mic.analyse(b'\x00\x08' * 160000)['warning'])
        clipped = array('h', [-32768, 32767] * 80000)
        if sys.byteorder != 'little':
            clipped.byteswap()
        report = mic.analyse(clipped.tobytes())
        self.assertEqual(report['clipped'], 160000)
        self.assertIn('clipping', report['warning'])
