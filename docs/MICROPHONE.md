# Test the GUITION v3 microphone

This diagnostic tests the analog microphone on the GUITION JC1060P470C with an ESP32-P4 v3.x and ES8311. It records exactly ten seconds after you confirm on the touchscreen. It works independently of speech recognition, cloud accounts and the PC microphone.

## Try it over USB

1. Use a matching build of the `tessera-p4-v3` firmware from this source tree. Follow [the v3 build instructions](DEVELOPMENT.md) and [the USB installation guide](INSTALL.md#flash-the-panel). Keep a copy of the previous firmware. Use **Update (keeps settings)** for a working A/B panel.
2. On Windows, run `Tessera.cmd --setup` from the repository root if you have not set up its Python environment. Note the port in the editor. Quit the Tessera tray app to release the port for the test. Normal key actions will pause while the diagnostic owns USB.
3. Wake and unlock the panel. Keep its USB data cable connected. Run this command from the root of the checkout in PowerShell, replacing `COM5` with your port.

```powershell
.\host\.venv\Scripts\python.exe tools\microphone.py --port COM5 --play
```

4. On the panel, tap **Record 10 seconds**. When the red recording indicator appears, speak at a normal distance. Watch the green level meter. Tap **Cancel** at any time to discard the clip.
5. The panel stops its microphone before transferring the complete clip. Listen on your current PC output. The default test writes no file. Restart Tessera from the tray launcher when done.

To keep a WAV file, explicitly supply `--save "$HOME\Tessera-test.wav"`. Choose a new filename. This also works without `--play`. Playback through this helper is Windows-only. No system sound input or output defaults are changed.

## What to check

- A full take has **160,000 mono samples** at 16 kHz, 16 bits each. One 20 ms frame holds 320 samples. The panel allocates 320,000 bytes for the take in PSRAM only after a tap.
- Listen for clear speech. A live meter alone cannot establish intelligibility. The helper reports peak, RMS after removing DC, clipped samples and overruns. A constant signal, very low level or frequent clipping produces a warning. A hardware read failure or overrun rejects the take.
- Tap **Cancel** during recording and check that the helper discards the clip. The codec and touchscreen share an I²C bus, so check that touch still works immediately after cancellation and after a full recording.
- Disconnect the PC during a separate test. Reconnecting must require a new confirmation. Verify that brightness, icons and normal key actions still work after closing the helper and reopening Tessera.

## Limits and privacy

Recording is off at boot. The helper requests a visible prompt, and the on-panel button is the only way to authorize a recording. The prompt expires after 45 seconds. Missing polls for 1.8 seconds, a screen lock, dimming, cancellation or a firmware update discard the current test. A new request cannot claim an existing take. The firmware does not save audio to flash. A recording already received by the PC cannot be recalled.

This is a fixed-duration test. It does not expose a system microphone, run a wake word detector, or open a call. It uses the board support package's existing I²C bus and pin definitions, a receive-only I²S channel and the ES8311 ADC. The speaker amplifier stays off.

## Diagnostic protocol

On a supported panel `get_info` reports `"micTest":1`. Each request uses `AD_MIC <16 lower-case hex digits> <operation>`. Generate a fresh identifier for each test. The identifier separates requests on a trusted link. It is not a password.

| Operation | Reply or effect |
| --- | --- |
| `ARM` | `AD_MIC WAIT` requests confirmation. No audio starts. |
| `POLL` | `WAIT`, `REC`, `READY` or `ERROR` after the `AD_MIC` prefix. The latter three include sample count, recent peak, clipped samples and DMA overruns. |
| `READ n` | After completion, request frames 0 through 499 in order. Each USB reply has `AD_MIC DATA n` and 640 bytes in hexadecimal. The final read clears the panel buffer. |
| `STOP` | Cancel and clear the buffer. A finished or expired session answers `AD_MIC CLOSED`. |

These messages are for a diagnostic transfer after recording. They are unsuitable for continuous audio. [Native UI tests](../tests/native/test_ui.cpp) exercise touch authorization, expiry, cancellation, sample limits and ordered transfers with synthetic data. Run `python -m unittest discover -s tests -p test_microphone.py` for the host checks.
