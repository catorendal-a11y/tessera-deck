// GUITION JC1060P470C v3. Use the display's existing I2C bus, an RX-only
// I2S channel and the onboard ES8311 analog input. Never enable the amplifier.
#include "test.h"
#include "bsp/esp-bsp.h"
#include "driver/i2s_std.h"
#include "esp_codec_dev_defaults.h"
#include "esp_timer.h"
#include <atomic>
#include <cstring>

namespace mic {
namespace {
std::atomic<int> overflows{0};
bool IRAM_ATTR overflow(i2s_chan_handle_t, i2s_event_data_t *, void *)
{
    overflows.fetch_add(1, std::memory_order_relaxed);
    return false;
}

struct Input {
    i2s_chan_handle_t rx = nullptr;
    const audio_codec_ctrl_if_t *ctrl = nullptr;
    const audio_codec_if_t *codec = nullptr;
    bool enabled = false;

    ~Input()
    {
        if (codec) {
            codec->enable(codec, false);
            audio_codec_delete_codec_if(codec);
        }
        if (enabled) i2s_channel_disable(rx);
        if (rx) i2s_del_channel(rx);
        if (ctrl) audio_codec_delete_ctrl_if(ctrl);
    }

    bool open()
    {
        audio_codec_i2c_cfg_t bus{};
        bus.bus_handle = bsp_i2c_get_handle();
        bus.port = BSP_I2C_NUM;
        bus.addr = ES8311_CODEC_DEFAULT_ADDR;
        if (!bus.bus_handle) return false;

        i2s_chan_config_t channel = I2S_CHANNEL_DEFAULT_CONFIG(CONFIG_BSP_I2S_NUM, I2S_ROLE_MASTER);
        channel.dma_desc_num = 8;
        channel.dma_frame_num = 160;
        if (i2s_new_channel(&channel, nullptr, &rx) != ESP_OK) return false;
        i2s_std_config_t fmt{};
        fmt.clk_cfg = I2S_STD_CLK_DEFAULT_CONFIG(Rate);
        fmt.slot_cfg = I2S_STD_PHILIPS_SLOT_DEFAULT_CONFIG(I2S_DATA_BIT_WIDTH_16BIT, I2S_SLOT_MODE_MONO);
        fmt.slot_cfg.slot_mask = I2S_STD_SLOT_LEFT;
        fmt.gpio_cfg.mclk = BSP_I2S_MCLK;
        fmt.gpio_cfg.bclk = BSP_I2S_SCLK;
        fmt.gpio_cfg.ws = BSP_I2S_LCLK;
        fmt.gpio_cfg.din = BSP_I2S_DSIN;
        fmt.gpio_cfg.dout = I2S_GPIO_UNUSED;
        i2s_event_callbacks_t callbacks{};
        callbacks.on_recv_q_ovf = overflow;
        if (i2s_channel_init_std_mode(rx, &fmt) != ESP_OK ||
            i2s_channel_register_event_callback(rx, &callbacks, nullptr) != ESP_OK ||
            i2s_channel_enable(rx) != ESP_OK) return false;
        enabled = true;

        ctrl = audio_codec_new_i2c_ctrl(&bus);
        if (!ctrl) return false;
        es8311_codec_cfg_t cfg{};
        cfg.ctrl_if = ctrl;
        cfg.codec_mode = ESP_CODEC_DEV_WORK_MODE_ADC;
        cfg.pa_pin = -1;
        cfg.use_mclk = true;
        cfg.digital_mic = false;
        cfg.no_dac_ref = true;
        codec = es8311_codec_new(&cfg);
        esp_codec_dev_sample_info_t fs{};
        fs.bits_per_sample = 16;
        fs.channel = 1;
        fs.sample_rate = Rate;
        return codec && codec->set_fs(codec, &fs) == 0 &&
               codec->enable(codec, true) == 0 && codec->set_mic_gain(codec, 24.0f) == 0;
    }
};
}

bool capture(bool (*active)(), bool (*push)(const int16_t *, int))
{
    Input in;
    if (!in.open()) return false;
    int16_t frame[Frame]{};
    // Drain codec setup transients, then count exactly 500 frames. A bounded
    // read lets a cancelled test release the ADC even if its clock disappears.
    constexpr int warmup = 10;
    bool ok = true;
    for (int i = -warmup; i < Frames; ++i) {
        size_t bytes = 0;
        if (i == 0) overflows.store(0);
        if (!active() || i2s_channel_read(in.rx, frame, sizeof(frame), &bytes, 120) != ESP_OK ||
            bytes != sizeof(frame) || (i >= 0 && !push(frame, overflows.load()))) {
            ok = false;
            break;
        }
    }
    memset(frame, 0, sizeof(frame));
    return ok;
}
}
