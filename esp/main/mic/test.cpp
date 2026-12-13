#include "test.h"
#include <algorithm>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <mutex>
#ifdef ESP_PLATFORM
#include "esp_heap_caps.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#endif

namespace mic {
#ifdef ESP_PLATFORM
bool capture(bool (*active)(), bool (*push)(const int16_t *, int));
static int64_t now() { return esp_timer_get_time() / 1000; }
#else
int64_t test_now;
static int64_t now() { return test_now; }
#endif

// No I2C, I2S or socket work under this lock. The LVGL thread only reads counters
// or changes the grant. USB transfers are pull-only, after the ADC has stopped.
static std::mutex guard;
static View state;
static char ticket[17];
static int64_t expires, hard_stop, requested;
static int next_frame;
static int16_t *pcm;
static bool worker;

static void discard()
{
    if (pcm) {
        memset(pcm, 0, Samples * sizeof(int16_t));
        free(pcm);
        pcm = nullptr;
    }
    const unsigned generation = state.generation;
    state = {};
    state.generation = generation;
    ticket[0] = 0;
}

static void expire()
{
    if (state.stage != Stage::Idle && (now() >= expires || now() >= hard_stop)) discard();
}

void tick() { std::lock_guard<std::mutex> lock(guard); expire(); }
void cancel() { std::lock_guard<std::mutex> lock(guard); discard(); }
View view() { std::lock_guard<std::mutex> lock(guard); expire(); return state; }

static bool push(const int16_t *frame, int overruns)
{
    std::lock_guard<std::mutex> lock(guard);
    expire();
    if (state.stage != Stage::Recording || !pcm || state.count + Frame > Samples) return false;
    int level = 0;
    for (int i = 0; i < Frame; ++i) {
        const int magnitude = std::abs(int(frame[i]));
        level = std::max(level, magnitude);
        if (magnitude >= 32767) ++state.clipped;
    }
    state.level = std::max(level, state.level * 4 / 5);
    state.overruns = overruns;
    memcpy(pcm + state.count, frame, Frame * sizeof(int16_t));
    state.count += Frame;
    return true;
}

static void finish(bool ok)
{
    std::lock_guard<std::mutex> lock(guard);
    worker = false;
    expire();
    if (state.stage != Stage::Recording) return;
    if (ok && state.count == Samples && !state.overruns) {
        state.stage = Stage::Ready;
        hard_stop = now() + 40000;
        next_frame = 0;
    } else {
        state.stage = Stage::Error;
    }
}

#ifdef ESP_PLATFORM
static void run(void *)
{
    auto active = [] { return view().stage == Stage::Recording; };
    const bool ok = active() && capture(active, push);
    finish(ok);
    vTaskDelete(nullptr);
}
#else
void test_frame(const int16_t *frame, int overruns)
{
    if (push(frame, overruns) && view().count == Samples) finish(true);
}
#endif

void approve(unsigned generation)
{
    std::lock_guard<std::mutex> lock(guard);
    expire();
    if (state.stage != Stage::Prompt || generation != state.generation || now() - requested < 700) return;
#ifdef ESP_PLATFORM
    pcm = static_cast<int16_t *>(heap_caps_malloc(Samples * sizeof(int16_t), MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT));
#else
    pcm = static_cast<int16_t *>(malloc(Samples * sizeof(int16_t)));
#endif
    state.stage = pcm ? Stage::Recording : Stage::Error;
    hard_stop = now() + 13000;
#ifdef ESP_PLATFORM
    if (pcm) {
        worker = true;
        if (xTaskCreate(run, "mic_test", 6144, nullptr, 4, nullptr) != pdPASS) {
            worker = false;
            state.stage = Stage::Error;
        }
    }
#endif
}

size_t command(const char *args, char (&reply)[ReplySize], bool binary)
{
    std::lock_guard<std::mutex> lock(guard);
    expire();
    auto result = [&](const char *text) -> size_t {
        return snprintf(reply, ReplySize, "AD_MIC %s", text);
    };
    if (strspn(args, "0123456789abcdef") != 16 || args[16] != ' ') return result("INVALID");
    const char *op = args + 17;
    if (!strcmp(op, "ARM")) {
        if (worker || state.stage != Stage::Idle) return result("BUSY");
        memcpy(ticket, args, 16);
        ticket[16] = 0;
        ++state.generation;
        state.stage = Stage::Prompt;
        requested = now();
        hard_stop = requested + 45000;
    } else if (state.stage == Stage::Idle || memcmp(ticket, args, 16)) {
        return result("CLOSED");
    }
    if (!strcmp(op, "STOP")) {
        discard();
        return result("CLOSED");
    }
    if (!strcmp(op, "POLL") || !strcmp(op, "ARM")) {
        expires = now() + 1800;
        if (state.stage == Stage::Prompt) return result("WAIT");
        const char *phase = state.stage == Stage::Ready ? "READY" :
                            state.stage == Stage::Error ? "ERROR" : "REC";
        return snprintf(reply, ReplySize, "AD_MIC %s %d %d %d %d", phase, state.count,
                        state.level, state.clipped, state.overruns);
    }
    if (state.stage != Stage::Ready || next_frame >= Frames) return result("INVALID");
    char expected[24];
    snprintf(expected, sizeof(expected), "READ %d", next_frame);
    if (strcmp(op, expected)) return result("INVALID");
    expires = now() + 1800;
    const auto *bytes = reinterpret_cast<const uint8_t *>(pcm + next_frame * Frame);
    const int seq = next_frame++;
    size_t written;
    if (binary) {
        reply[0] = static_cast<char>(seq >> 8);
        reply[1] = static_cast<char>(seq & 255);
        memcpy(reply + 2, bytes, Frame * 2);
        written = Frame * 2 + 2;
    } else {
        const char hex[] = "0123456789abcdef";
        written = snprintf(reply, ReplySize, "AD_MIC DATA %d ", seq);
        for (int i = 0; i < Frame * 2; ++i) {
            reply[written++] = hex[bytes[i] >> 4];
            reply[written++] = hex[bytes[i] & 15];
        }
        reply[written] = 0;
    }
    if (next_frame == Frames) discard();
    return written;
}
}
