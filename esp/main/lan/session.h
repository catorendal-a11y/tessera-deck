#pragma once
#include <cstddef>
#include <cstdint>
#include "api_noise.h"

namespace lan {
// One Noise message per record. Size includes the tag, excludes the two-byte length.
// There is no plaintext or discovery fallback on this socket.
constexpr uint16_t Port = 47631;
constexpr size_t MaxLine = 1099, MaxReply = 1536;
class Session {
public:
    bool open(int socket, const uint8_t key[32], int64_t now);
    void close_link();
    bool present() const { return fd >= 0; }
    bool ready() const { return identified; }
    // Returns a complete newline-terminated command, 0 for partial input and -1 for a dead link.
    int receive(uint8_t *line, size_t capacity, int64_t now);
    bool send_line(const char *text, size_t len);
private:
    int fd = -1;
    bool secure = false, identified = false;
    int64_t deadline = 0;
    size_t used = 0;
    uint8_t incoming[MaxLine + NOISE_TAG + 2]{};
    uint8_t outgoing[MaxReply + NOISE_TAG + 2]{};
    uint8_t psk[32]{};
    noise_cipher_t tx{}, rx{};
    int pump(uint8_t *line, size_t capacity, int64_t now);
    bool transmit(size_t n);
    bool handshake();
};
} // namespace lan
