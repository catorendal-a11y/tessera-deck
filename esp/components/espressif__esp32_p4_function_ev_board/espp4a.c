/*
 * SPDX-FileCopyrightText: 2026 Tessera contributors
 *
 * SPDX-License-Identifier: Apache-2.0
 */

/* Screen and touch of the SmartArduino ESPP4-A DevKit: one ST7102 chip that drives a 480 x 854 portrait panel over two
 * MIPI DSI lanes and reports touch over I2C with the protocol of the ST7123. Reset order, init table and timing are
 * those of the maker's board files (Apache-2.0, components/espp4_a_boards in github.com/SmartArduino/ESPP4-A). */
#include "sdkconfig.h"

#if CONFIG_TESSERA_BOARD_P4_ESPP4A
#include "driver/gpio.h"
#include "esp_check.h"
#include "esp_lcd_panel_io.h"
#include "esp_lcd_panel_ops.h"
#include "esp_lcd_touch_st7123.h"
#include "esp_log.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"

#include "bsp/display.h"
#include "bsp/esp32_p4_function_ev_board.h"
#include "espp4a.h"

#if CONFIG_BSP_LCD_COLOR_FORMAT_RGB888
#error "ESPP4-A: choose RGB565. 24-bit pixels at 36 MHz leave no room on two 440 Mbit/s lanes."
#endif
#if CONFIG_BSP_DISPLAY_LVGL_AVOID_TEAR
#error "ESPP4-A: turn off BSP_DISPLAY_LVGL_AVOID_TEAR. It rules out the rotation this portrait panel needs."
#endif

static const char *TAG = "espp4a";

typedef struct {
    uint8_t cmd;
    const uint8_t *data;
    uint8_t len;
    uint16_t delay_ms;
} lcd_init_cmd_t;

static const lcd_init_cmd_t init_cmds[] = {
    {0x10, NULL, 0, 5},
    {0x28, NULL, 0, 5},
    {0x99, (uint8_t[]){0x71, 0x02, 0xa2}, 3, 0},
    {0x99, (uint8_t[]){0x71, 0x02, 0xa3}, 3, 0},
    {0x99, (uint8_t[]){0x71, 0x02, 0xa4}, 3, 0},
    {0xA4, (uint8_t[]){0x31}, 1, 0},
    {0xB0, (uint8_t[]){0x22, 0x6B, 0x1E, 0x75, 0x2F, 0x39, 0x43}, 7, 0},
    {0xB7, (uint8_t[]){0x7D, 0x7D}, 2, 0},
    {0xBF, (uint8_t[]){0x90, 0x90}, 2, 0},
    {0xBA, (uint8_t[]){0x72, 0x76, 0x52, 0xD6, 0xC0, 0x20, 0x00, 0x00}, 8, 0},
    {0xD7, (uint8_t[]){0x00, 0x0B, 0xC6, 0x19, 0xAB, 0xAB}, 6, 0},
    {0xA3, (uint8_t[]){0x51, 0x03, 0x88, 0x00, 0x44, 0x00, 0x00, 0x00, 0x00, 0x04, 0x5C, 0xCF, 0x00, 0x1A, 0x00, 0x45,
                       0x05, 0x00, 0x00, 0x00, 0x00, 0x46, 0x00, 0x00, 0x02, 0x20, 0x52, 0x00, 0x00, 0x00, 0x00, 0xFF}, 32, 0},
    {0xA7, (uint8_t[]){0x19, 0x19, 0x00, 0x64, 0x40, 0x05, 0x14, 0x40, 0x00, 0x04, 0x03, 0xCF, 0xCF, 0x00, 0x64, 0x40,
                       0x23, 0x67, 0x01, 0x00, 0x02, 0x00, 0xCF, 0xCF, 0x00, 0x64, 0x40, 0x4B, 0x5A, 0x00, 0x00, 0x02,
                       0x01, 0xCF, 0xCF, 0x00, 0x24, 0x40, 0x69, 0x78, 0x00, 0x00, 0x00, 0x00, 0xCF, 0xCF, 0x00, 0x44}, 48, 0},
    {0xA6, (uint8_t[]){0x30, 0x00, 0x24, 0x77, 0x36, 0x00, 0x37, 0x00, 0x5C, 0xCF, 0x02, 0xE4, 0x99, 0x00, 0x0B, 0x00,
                       0x0B, 0xCF, 0x5C, 0x02, 0xA4, 0x11, 0x00, 0x00, 0x00, 0x00, 0x5C, 0xCF, 0x00, 0xAC, 0x11, 0x00,
                       0x00, 0x00, 0x00, 0x5C, 0xCF, 0x00, 0x00, 0x06, 0x00, 0x00, 0x00, 0x00}, 44, 0},
    {0xA7, (uint8_t[]){0x19, 0x19, 0x00, 0x64, 0x40, 0x05, 0x14, 0x40, 0x00, 0x04, 0x03, 0x5C, 0xCF, 0x00, 0x64, 0x40,
                       0x23, 0x67, 0x01, 0x00, 0x02, 0x00, 0x5C, 0xCF, 0x00, 0x64, 0x40, 0x4B, 0x5A, 0x00, 0x00, 0x02,
                       0x01, 0x5C, 0xCF, 0x00, 0x24, 0x40, 0x69, 0x78, 0x00, 0x00, 0x00, 0x00, 0x5C, 0xCF, 0x00, 0x44}, 48, 0},
    {0xAC, (uint8_t[]){0x13, 0x10, 0x01, 0x00, 0x1C, 0x12, 0x02, 0x1B, 0x18, 0x09, 0x19, 0x1A, 0x1B, 0x1B, 0x18, 0x1B,
                       0x0B, 0x11, 0x00, 0x02, 0x1C, 0x0A, 0x02, 0x18, 0x18, 0x08, 0x19, 0x1A, 0x1B, 0x1B, 0x18, 0x1B,
                       0xFF, 0xFF, 0xFF, 0xFF, 0x00}, 37, 0},
    {0xAD, (uint8_t[]){0xCC, 0x40, 0x46, 0x11, 0x04, 0x5C, 0xCF}, 7, 0},
    {0xE8, (uint8_t[]){0x30, 0x07, 0x00, 0xEB, 0xEB, 0x9C, 0x00, 0xE2, 0x04, 0x00, 0x00, 0x00, 0x00, 0xEF}, 14, 0},
    {0xE9, (uint8_t[]){0x3C, 0x7F, 0x08, 0x0C, 0x1A, 0x7A, 0x22, 0x1A, 0x33}, 9, 0},
    {0x75, (uint8_t[]){0x03, 0x04}, 2, 0},
    {0xE7, (uint8_t[]){0x8B, 0x3C, 0x00, 0x0C, 0xF0, 0x5D, 0x00, 0x5D, 0x05, 0x5D, 0x00, 0x5D, 0x00, 0xFF, 0x00, 0x08,
                       0x7B, 0x00, 0x00, 0xC8, 0x6A, 0x5A, 0x08, 0x1A, 0x3C, 0x00, 0x91, 0x01, 0xCC, 0x01, 0x7F, 0xF0,
                       0x22}, 33, 0},
    {0xC8, (uint8_t[]){0x00, 0x00, 0x15, 0x26, 0x44, 0x00, 0x78, 0x03, 0xBE, 0x06, 0x11, 0x1C, 0x09, 0x8A, 0x03, 0x21,
                       0xD4, 0x01, 0x11, 0x0F, 0x22, 0x4A, 0x0F, 0x8F, 0x0A, 0x32, 0xF0, 0x0A, 0x41, 0x0D, 0xF3, 0x80,
                       0x0D, 0xAE, 0xC5, 0x03, 0xC4}, 37, 0},
    {0xC9, (uint8_t[]){0x00, 0x00, 0x15, 0x26, 0x44, 0x00, 0x78, 0x03, 0xBE, 0x06, 0x11, 0x1C, 0x09, 0x8A, 0x03, 0x21,
                       0xD4, 0x01, 0x11, 0x0F, 0x22, 0x4A, 0x0F, 0x8F, 0x0A, 0x32, 0xF0, 0x0A, 0x41, 0x0D, 0xF3, 0x80,
                       0x0D, 0xAE, 0xC5, 0x03, 0xC4}, 37, 0},
    {0x11, NULL, 0, 150},
    {0x29, NULL, 0, 50},
};

static esp_err_t reset_panel(void)
{
    const gpio_config_t pins = {
        .pin_bit_mask = BIT64(BSP_LCD_RST) | BIT64(BSP_LCD_TOUCH_RST),
        .mode = GPIO_MODE_OUTPUT,
    };
    ESP_RETURN_ON_ERROR(gpio_config(&pins), TAG, "Reset pins failed");
    gpio_set_level(BSP_LCD_TOUCH_RST, 1);  /* stays high: the chip is reset through the LCD line */
    gpio_set_level(BSP_LCD_RST, 1);
    vTaskDelay(pdMS_TO_TICKS(100));
    gpio_set_level(BSP_LCD_RST, 0);
    vTaskDelay(pdMS_TO_TICKS(100));
    gpio_set_level(BSP_LCD_RST, 1);
    vTaskDelay(pdMS_TO_TICKS(120));
    return ESP_OK;
}

esp_err_t espp4a_panel_new(esp_lcd_dsi_bus_handle_t bus, esp_lcd_panel_io_handle_t io, esp_lcd_panel_handle_t *ret_panel)
{
    ESP_LOGI(TAG, "Install ST7102 LCD panel (ESPP4-A)");
    ESP_RETURN_ON_ERROR(reset_panel(), TAG, "LCD panel reset failed");
    for (size_t i = 0; i < sizeof(init_cmds) / sizeof(init_cmds[0]); ++i) {
        const lcd_init_cmd_t *step = &init_cmds[i];
        ESP_RETURN_ON_ERROR(esp_lcd_panel_io_tx_param(io, step->cmd, step->data, step->len), TAG, "Init command 0x%02X failed", step->cmd);
        if (step->delay_ms) {
            vTaskDelay(pdMS_TO_TICKS(step->delay_ms));
        }
    }
    const esp_lcd_dpi_panel_config_t dpi_config = {
        .dpi_clk_src = MIPI_DSI_DPI_CLK_SRC_DEFAULT,
        .dpi_clock_freq_mhz = 36,
        .virtual_channel = 0,
        .in_color_format = LCD_COLOR_FMT_RGB565,
        .out_color_format = LCD_COLOR_FMT_RGB565,
        .num_fbs = CONFIG_BSP_LCD_DPI_BUFFER_NUMS,
        .video_timing = {
            .h_size = BSP_LCD_PANEL_H_RES,
            .v_size = BSP_LCD_PANEL_V_RES,
            .hsync_back_porch = 20,
            .hsync_pulse_width = 5,
            .hsync_front_porch = 60,
            .vsync_back_porch = 6,
            .vsync_pulse_width = 5,
            .vsync_front_porch = 195,
        },
    };
    esp_lcd_panel_handle_t panel = NULL;
    ESP_RETURN_ON_ERROR(esp_lcd_new_panel_dpi(bus, &dpi_config, &panel), TAG, "New DPI panel failed");
    esp_err_t ret = esp_lcd_panel_init(panel);
    if (ret == ESP_OK) {
        ret = esp_lcd_dpi_panel_enable_dma2d(panel);
    }
    if (ret != ESP_OK) {
        esp_lcd_panel_del(panel);
        return ret;
    }
    *ret_panel = panel;
    return ESP_OK;
}

static esp_err_t (*read_st7123)(esp_lcd_touch_handle_t tp);

/* esp_lvgl_port restarts the panel when reading touch fails. This chip can leave a read without an acknowledge, so a
 * failed one counts as "no finger" and the next poll tries again. */
static esp_err_t read_touch(esp_lcd_touch_handle_t tp)
{
    static bool failing = false;
    const esp_err_t err = read_st7123(tp);
    if ((err != ESP_OK) != failing) {  /* once per change: the log shares the UART with the host */
        failing = !failing;
        ESP_LOGW(TAG, "Touch %s", failing ? "does not answer" : "answers again");
    }
    return ESP_OK;
}

esp_err_t espp4a_touch_new(i2c_master_bus_handle_t i2c, esp_lcd_panel_io_handle_t *ret_io, esp_lcd_touch_handle_t *ret_touch)
{
    esp_lcd_panel_io_i2c_config_t io_config = ESP_LCD_TOUCH_IO_I2C_ST7123_CONFIG();
    io_config.transaction_timeout_ms = 20;  /* by default a read without an acknowledge waits for ever */
    ESP_RETURN_ON_ERROR(esp_lcd_new_panel_io_i2c(i2c, &io_config, ret_io), TAG, "Touch IO failed");
    const esp_lcd_touch_config_t config = {
        .x_max = BSP_LCD_PANEL_H_RES,
        .y_max = BSP_LCD_PANEL_V_RES,
        .rst_gpio_num = GPIO_NUM_NC,  /* reset_panel holds it high, as the maker's code does */
        .int_gpio_num = BSP_LCD_TOUCH_INT,
    };
    ESP_RETURN_ON_ERROR(esp_lcd_touch_new_i2c_st7123(*ret_io, &config, ret_touch), TAG, "ST7123 touch failed");
    read_st7123 = (*ret_touch)->read_data;
    (*ret_touch)->read_data = read_touch;
    /* These three would each print a line for every failed read. */
    esp_log_level_set("ST7123", ESP_LOG_NONE);
    esp_log_level_set("lcd_panel.io.i2c", ESP_LOG_NONE);
    esp_log_level_set("i2c.master", ESP_LOG_NONE);
    return ESP_OK;
}
#endif  // CONFIG_TESSERA_BOARD_P4_ESPP4A
