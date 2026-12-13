#pragma once
#include <cstddef>
#include <cstdint>

namespace mic {
constexpr int Rate = 16000, Samples = 10 * Rate, Frame = Rate / 50;
constexpr int Frames = Samples / Frame, ReplySize = 1400;
enum class Stage { Idle, Prompt, Recording, Ready, Error };
struct View {
    Stage stage = Stage::Idle;
    unsigned generation = 0;
    int count = 0, level = 0, clipped = 0, overruns = 0;
};

// The console may request a prompt. Only the local touchscreen calls approve().
View view();
void approve(unsigned generation);
void cancel();
void tick();
size_t command(const char *args, char (&reply)[ReplySize], bool binary = false);

#ifndef ESP_PLATFORM
// Supply clock and samples in the native tests, without starting an audio device.
extern int64_t test_now;
void test_frame(const int16_t *samples, int overruns = 0);
#endif
}
