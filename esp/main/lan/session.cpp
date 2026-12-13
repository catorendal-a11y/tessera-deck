#include "session.h"
#include <cerrno>
#include <cstring>
#ifdef ESP_PLATFORM
#include "lwip/sockets.h"
#else
#include <sys/socket.h>
#include <unistd.h>
#endif

namespace lan {
static constexpr uint8_t Domain[] = "Tessera/LAN/1";

bool Session::open(int socket, const uint8_t key[32], int64_t now)
{
    if (fd >= 0 || socket < 0) return false;
    fd = socket;
    memcpy(psk, key, sizeof(psk));
    deadline = now + 2500;
    return true;
}

void Session::close_link()
{
    if (fd >= 0) ::close(fd);
    fd = -1;
    used = 0;
    secure = identified = false;
    noise_wipe(psk, sizeof(psk));
    noise_wipe(&tx, sizeof(tx));
    noise_wipe(&rx, sizeof(rx));
}

bool Session::transmit(size_t n)
{
    outgoing[0] = n >> 8;
    outgoing[1] = n & 255;
    // A stalled peer must never stall USB or the watchdog. A partial write ends this
    // session instead of repeating a record with the wrong nonce.
    return send(fd, outgoing, n + 2, MSG_DONTWAIT) == static_cast<int>(n + 2);
}

bool Session::handshake()
{
    noise_handshake_t hs{};
    uint8_t empty = 0;
    size_t size = 0;
    const bool ok = !noise_init(&hs, false, Domain, sizeof(Domain)-1) &&
        !noise_read_message1(&hs, psk, incoming + 2, 48, &empty, 0, &size) &&
        !noise_write_message2(&hs, &empty, 0, outgoing + 2, 48, &size) &&
        !noise_split(&hs, &tx, &rx) && transmit(size);
    noise_wipe(&hs, sizeof(hs));
    noise_wipe(psk, sizeof(psk));
    return ok;
}

int Session::pump(uint8_t *line, size_t capacity, int64_t now)
{
    if (now >= deadline) return -1;
    for (;;) {
        const size_t n = used < 2 ? 0 : (size_t(incoming[0]) << 8) | incoming[1];
        if (used >= 2 && ((!secure && n != 48) ||
            (secure && (n <= NOISE_TAG || n > MaxLine + NOISE_TAG)))) return -1;
        if (used >= 2 && used == n + 2) {
            used = 0;
            if (!secure) {
                secure = handshake();
                return secure ? 0 : -1;
            }
            const size_t length = n - NOISE_TAG;
            if (capacity <= length || noise_decrypt(&rx, incoming + 2, n, line)) return -1;
            for (size_t i = 0; i < length; ++i)
                if (line[i] == 0 || line[i] == '\r' || line[i] == '\n') return -1;
            line[length] = 0;
            const auto cmd = reinterpret_cast<const char *>(line);
            // The first encrypted record proves possession of this session's traffic key.
            if (!identified && strcmp(cmd, "{\"cmd\":\"get_info\"}")) return -1;
            if (!strncmp(cmd,"AD_OTA_",7) || !strncmp(cmd,"AD_ETH",6) ||
                !strncmp(cmd,"AD_PRESS",8) || !strncmp(cmd,"FQ_",3)) return -1;
            identified = true;
            deadline = now + 3500;
            line[length] = '\n';
            return length + 1;
        }
        const int got = recv(fd, incoming + used, n + 2 - used, MSG_DONTWAIT);
        if (got < 0 && (errno == EAGAIN || errno == EWOULDBLOCK || errno == EINTR)) return 0;
        if (got <= 0) return -1;
        used += got;
    }
}

int Session::receive(uint8_t *line, size_t capacity, int64_t now)
{
    const int result = pump(line, capacity, now);
    if (result < 0) close_link();
    return result;
}

bool Session::send_line(const char *text, size_t len)
{
    if (!identified) return false;
    if (len && len <= MaxReply &&
        !noise_encrypt(&tx, reinterpret_cast<const uint8_t *>(text), len, outgoing + 2) &&
        transmit(len + NOISE_TAG)) return true;
    close_link();
    return false;
}
} // namespace lan
