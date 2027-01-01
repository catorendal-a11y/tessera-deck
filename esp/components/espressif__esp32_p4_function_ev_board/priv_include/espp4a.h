/*
 * SPDX-FileCopyrightText: 2026 Tessera contributors
 *
 * SPDX-License-Identifier: Apache-2.0
 */

/* Screen and touch of the SmartArduino ESPP4-A DevKit (CONFIG_TESSERA_BOARD_P4_ESPP4A). */
#pragma once
#include "driver/i2c_master.h"
#include "esp_err.h"
#include "esp_lcd_mipi_dsi.h"
#include "esp_lcd_touch.h"
#include "esp_lcd_types.h"

#define ESPP4A_LANE_MBPS (440)

/* Resets the ST7102, sends its init table through `io` and starts the video on `bus`. */
esp_err_t espp4a_panel_new(esp_lcd_dsi_bus_handle_t bus, esp_lcd_panel_io_handle_t io, esp_lcd_panel_handle_t *ret_panel);

/* Call after espp4a_panel_new: touch is part of the same chip and answers only once that runs. */
esp_err_t espp4a_touch_new(i2c_master_bus_handle_t i2c, esp_lcd_panel_io_handle_t *ret_io, esp_lcd_touch_handle_t *ret_touch);
