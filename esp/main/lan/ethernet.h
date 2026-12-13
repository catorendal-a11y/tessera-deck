#pragma once
#include <cstddef>
#include <cstdint>
#include "cJSON.h"
namespace lan {
// Called on the console task only. The driver task never touches the command parser.
void init();
bool configure(const char *args);
void describe(cJSON *info);
void usb_activity();
bool polling();
int read_line(uint8_t *buffer, size_t capacity);
bool active();
void reply(const char *data, size_t len);
}
