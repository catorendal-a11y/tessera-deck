# SmartArduino ESPP4-A DevKit (ESP32-P4)

[Back to the README](../README.md)

<p align="center">
  <img src="images/espp4a-render.png" alt="The main page with 18 keys and the sidebar at 854 x 480" width="720">
  <br>
  <sub>The main page at 854 x 480, drawn on a PC by the native renderer. Not a photo of the board.</sub>
</p>

> [!WARNING]
> Nobody has run this build on the board yet. It compiles, the UI tests pass at 854 x 480, and the pins, panel timing and init table are the ones the maker's own examples use. If you have the board, please say how it goes.

The firmware also builds for the development board of the [ESPP4-A module](https://github.com/SmartArduino/ESPP4-A): an ESP32-P4 with a v3.x chip, 16 MB flash and a 5-inch 480 x 854 touch screen (ST7102). The panel reports the board id `tessera-p4-espp4a`, 854 x 480, protocol 4. It needs no Wi-Fi: as on the other boards, the PC reaches the panel over the USB cable.

To build it yourself, from the `esp` folder, with ESP-IDF 6.1:

```
cd esp
idf.py -B build/espp4-a -DSDKCONFIG=build/espp4-a/sdkconfig -DSDKCONFIG_DEFAULTS="sdkconfig.defaults;boards/espp4-a.defaults" build
python ../tools/package_firmware.py build/espp4-a ../dist --board tessera-p4-espp4a
```

`idf.py -B build/espp4-a -p COM5 flash` writes the build straight to the board (use your board's port). This replaces the firmware that is on it. The package lands in `dist/` as `tessera-firmware-tessera-p4-espp4a-<version>.zip`.

Plug the cable into the USB-C port marked UART-DEBUG (a CH340X USB-UART bridge), for flashing and for use. A board without Tessera firmware does not answer the host, so the firmware dialog asks before it restarts the board to read its chip. An ESP32-P4 v3.x chip behind a USB-UART bridge can be this board or an Elecrow CrowPanel Advance 7.0 with a newer chip, which Tessera has no firmware for. The dialog says so and leaves the choice to you.

## How it differs from the other P4 boards

| | |
|---|---|
| Screen | The glass is portrait and the UI is drawn for landscape, so LVGL draws 854 x 480 and the ESP32-P4's PPA turns each redrawn area by 90°. LVGL turns the touch points the same way. |
| MIPI DSI | 2 lanes at 440 Mbit/s, 36 MHz pixel clock, PHY power from LDO3 (2.5 V), reset on GPIO46 |
| Touch | In the same chip as the screen, with the protocol of the ST7123: I2C address 0x55, SDA 49, SCL 48, polled. Its reset, GPIO47, stays high. |
| Backlight | GPIO24, PWM at 20 kHz. That pin is also D- of the chip's USB Serial/JTAG, so this build does not use that port. |
| Host link | UART0 (GPIO37/38) at 921600 baud through the CH340X |
| Display options | RGB565 only, without the avoid-tearing mode: the build stops if either is changed |
| Memory | DIO flash and PSRAM at 250 MHz, as in the maker's examples |

The screen can show the picture the wrong way up for how you place the board. Change `BSP_LCD_ROTATION` in `include/bsp/display.h` to `LV_DISPLAY_ROTATION_270` and build again; touch follows.

A touch read that fails counts as "no finger" on this board, and the log says once that touch does not answer.

The code is behind `CONFIG_TESSERA_BOARD_P4_ESPP4A` in `components/espressif__esp32_p4_function_ev_board`; the screen and touch setup is in `espp4a.c`.
