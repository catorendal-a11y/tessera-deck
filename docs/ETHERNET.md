# Wired Ethernet on the GUITION v3

Use the panel away from the USB port on your PC. Plug the panel into a USB-C wall supply for power and into your router or switch for data. The PC runs Tessera, sends the layout and handles key presses. Keep it signed in with the tray app running. The editor can stay closed.

This option is for the RJ45-equipped **GUITION JC1060P470C with ESP32-P4 revision v3.x and IP101**. Ethernet starts off. USB works without pairing. The PC can use Wi-Fi if it can reach wired devices on the same trusted network.

```text
PC running Tessera ── home router or switch ── RJ45 on the panel
USB-C wall supply ─────────────────────────── USB-C on the panel
```

## Pair once over USB

1. Use a host and a `tessera-p4-v3` firmware package built from the same revision with Ethernet support. For a development build, follow [Build from source](#build-from-source) first. Save a copy of your working installation, including profiles and icons.
2. Connect the panel to the PC with a **USB data cable**. If the panel needs the new firmware, use **Panel → Panel firmware and updates → Update (keeps settings)** on an existing A/B installation. Leave USB connected until the panel restarts and the editor sees it. For a blank or single-slot panel, follow [Flash the panel](INSTALL.md#flash-the-panel).
3. Plug the panel's Ethernet cable into the router or switch. In **Panel → Ethernet**, select **Pair over USB**. This creates a key and enables Ethernet. If the panel is already paired and enabled, skip this step.
4. Leave **Panel IPv4 address** blank. Wait for **Paired · Ethernet ready** and an IP address. **USB active** is expected while the PC is using USB.
5. Keep RJ45 connected. Move the USB-C cable from the PC to the wall supply. Allow time for startup, DHCP and automatic retries. Look for **LAN** on the panel and **Ethernet active** in the editor.

## Check the connection

| Panel | Meaning | Quick check |
| --- | --- | --- |
| **USB** | The host is using USB. An Ethernet address can still be visible. | With Chrome in front, tap a configured **New tab** key once. One tab should open. |
| **LAN** | The paired host has established an encrypted session. | Repeat the same tap on wall power. Check the profile, icons and live controls. |
| **NO PC** | There is no active host session. | Check power, the tray app and both ends of the network cable. |

To test recovery, unplug only RJ45 while on wall power. Wait for **NO PC**, reconnect RJ45 and wait for **LAN**. No old press should run. Tap once and check for one new tab. Restore USB data to the PC and confirm **USB** takes priority. Repeat after restarting the host and after restarting the panel.

If another program holds the USB port or the PC lacks permission to open it, Tessera keeps the working LAN connection. Once the host can open the remembered or pinned port and verify the panel, it switches to USB. If neither connection works, check the host log for both errors.

## Troubleshooting

| Symptom | What to do |
| --- | --- |
| No **Ethernet** entry | Quit the old tray app and editor. Start the matching host with `Tessera.cmd` and reopen **Panel**. |
| **Pair over USB** unavailable | Check that the host sees the correct v3 panel over USB and that the installed firmware includes this feature. A charge-only cable cannot pair. |
| **waiting for cable** or **waiting for DHCP** | Check the switch port and cable, then the router's DHCP leases. The panel needs an address from the router. |
| **ready** but no **LAN** after switching to wall power | Check that the PC can reach the wired network. Check guest network isolation. Try **Reconnect** to restart the host's connection attempts. |
| Discovery fails across network segments | Enter the panel's private IPv4 address under **Panel → Ethernet** and choose **Save address**. This changes where the host connects. The router still assigns the address. Clear and save the box to restore automatic discovery. |
| Authentication fails or you changed PCs | Unlock the credential store. If needed, use **Pair again** over trusted USB to replace the saved key. |
| **driver error** | Verify the board, chip revision and package. Reconnect USB for diagnosis. |

**Disable** keeps the key for **Enable**. **Forget device** disables Ethernet and removes the pairing from this host and the connected panel. Pairing, enabling, disabling, forgetting and firmware installation all require USB. One host configuration stores one paired panel. When replacing a panel, forget the old one over USB first.

To return to a previous build, forget the pairing over USB, install the saved compatible firmware through **Update (keeps settings)** and restore the matching host with the tray app closed. A later update can overwrite the other A/B slot. Keep your original package and any flash backup private.

## How the link works

- The PC first looks for a responding USB panel. If USB is unavailable, the host tries the saved address and then the paired mDNS instance. A manual override limits attempts to that address. The host accepts private IPv4 addresses in the RFC 1918 ranges.
- USB activity closes the network session. After 3.5 seconds of USB inactivity the paired panel can accept one network session. A charger sends no Tessera heartbeats.
- Switching links drops partial transfers and queued input. The host tracks press numbers across transports until the panel's boot ID changes.
- The host keeps the key under Windows DPAPI or in the Linux keyring. The panel stores it in NVS. A raw flash backup can contain the key. Keep the network trusted and do not forward the panel port to the Internet. The editor and control API stay on loopback. See [Security](../SECURITY.md).

## Wire protocol

The [GUITION board](https://main.guition.com/doc/%E6%9B%B4%E6%96%B0%E5%8E%86%E5%8F%B2.html) uses the ESP32-P4 EMAC in RMII mode with IP101 at address 1. MDC is GPIO31, MDIO is GPIO52, reset is GPIO51 and the external reference clock is GPIO50. The other RMII pins use the ESP-IDF 6.1 P4 defaults.

- USB accepts `AD_ETH PAIR <64 lowercase hex characters>`, `AD_ETH ON`, `AD_ETH OFF` and `AD_ETH FORGET`. The panel replies `AD_ETH OK` or `AD_ETH INVALID`. The host generates a fresh 256-bit secret and keeps it out of the editor and profiles.
- The panel advertises `tessera-<12 hex digits>._tessera._tcp.local.`. The host initiates TCP to the panel on port 47631. Discovery supplies an address. The paired key authenticates the connection.
- Both ends use `Noise_NNpsk0_25519_ChaChaPoly_SHA256` with prologue `Tessera/LAN/1`. Each handshake message has 48 bytes and an empty payload. The host uses `noiseprotocol`. The panel reuses `api_crypto` and `api_noise` from [Tessera's ESPHome beta](https://github.com/catorendal-a11y/tessera-deck/tree/24420eacf834d8251d121ec8f6b196d11342b531/main/api) without its Wi-Fi stack.
- Each record begins with an unsigned two-byte big-endian size excluding the length field. After the handshake, a record contains one encrypted UTF-8 line without a terminator plus a 16-byte tag. Maximum plaintext sizes are 1,099 bytes to the panel and 1,536 bytes to the host. The first encrypted command is `{"cmd":"get_info"}`. The host checks both board ID and paired name.
- The link carries [protocol 4](PROTOCOL.md) commands and events. It rejects `AD_ETH`, `AD_OTA_`, `AD_PRESS`, `FQ_`, embedded CR/LF/NUL, bad authentication and invalid sizes. There is no plaintext fallback.

## Build from source

Use a clean checkout and an activated ESP-IDF 6.1 environment for ESP32-P4 on Linux or WSL. Run from the repository root.

```bash
cd esp
python3 ../tools/v3_sdkconfig.py sdkconfig build/tessera-p4-v3/sdkconfig
idf.py -B build/tessera-p4-v3 -DSDKCONFIG="$PWD/build/tessera-p4-v3/sdkconfig" \
  -DIDF_TARGET=esp32p4 -DSDKCONFIG_DEFAULTS="sdkconfig.defaults;boards/tessera-p4-v3.defaults" build
cd ..
python3 tools/package_firmware.py esp/build/tessera-p4-v3 dist --board tessera-p4-v3
```

On Windows, use a separate checkout at the same commit. Put the resulting `dist/tessera-firmware-tessera-p4-v3-<version>.zip` in its top-level `firmware/` folder. Create the folder if needed. Quit any other running copy of Tessera and start `Tessera.cmd` from this checkout. Select the locally built package when [pairing](#pair-once-over-usb). A development build can have the same version as a release with different features.

## Automated tests

In the same ESP-IDF environment, build the native UI and a local test peer. The peer runs the panel's Noise and framing code against the Python host over a socket pair. This checks authentication, fragmentation, replay rejection, reconnect and USB-only commands. It does not exercise the physical Ethernet controller.

```bash
cmake -S tests/native -B build/native -G Ninja -DCMAKE_BUILD_TYPE=Release -DTESSERA_LAN_TESTS=ON
cmake --build build/native --target lan_peer test_ui
python -m pip install --no-deps --target build/lan-libs noiseprotocol==0.3.1
PYTHONPATH=build/lan-libs python tests/lan_interop.py build/native/lan_peer
build/native/test_ui build/native/out
TESSERA_SCREEN=800x480 build/native/test_ui build/native/out-small
```

For the host suite, use PowerShell in a clean Windows checkout with Python and Node.js available.

```powershell
python -m venv host\.venv
.\host\.venv\Scripts\python.exe -m pip install --require-hashes -r host\requirements.lock
.\host\.venv\Scripts\python.exe -m unittest discover -s tests
```
