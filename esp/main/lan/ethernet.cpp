#include "ethernet.h"
#include "session.h"
#include "api_crypto.h"
#include "esp_mac.h"
#include "esp_timer.h"
#include "nvs.h"
#include "lwip/sockets.h"
#include <cstdio>
#include <cstring>
#include <fcntl.h>

extern "C" {
void eth_request(bool on, const char *name, uint16_t port);
uint32_t eth_ip(void);
const char *eth_state(void);
}

namespace lan {
namespace {
struct Settings {
    uint8_t enabled;
    uint8_t key[32];
};
static Settings config{};
static Session peer;
static int listener = -1;
static uint32_t bound_ip = 0;
static char hostname[32];
static int64_t usb_until = 0, retry = 0;
static bool available = false;

static int64_t now_ms() { return esp_timer_get_time() / 1000; }
static bool paired(const Settings &s) {
    uint8_t bits = 0;
    for (auto v : s.key) bits |= v;
    return bits != 0;
}
static void shutdown_link()
{
    peer.close_link();
    if (listener >= 0) ::close(listener);
    listener = -1;
    bound_ip = 0;
}
static int listen_on(uint32_t address)
{
    const int fd = socket(AF_INET, SOCK_STREAM, IPPROTO_TCP);
    if (fd < 0) return -1;
    const int one = 1;
    setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &one, sizeof(one));
    sockaddr_in local{};
    local.sin_family = AF_INET;
    local.sin_port = htons(Port);
    local.sin_addr.s_addr = address;
    if (fcntl(fd, F_SETFL, O_NONBLOCK) < 0 ||
        bind(fd, reinterpret_cast<sockaddr *>(&local), sizeof(local)) || listen(fd, 1)) {
        ::close(fd);
        return -1;
    }
    return fd;
}
static int nibble(char c) {
    return c >= '0' && c <= '9' ? c-'0' : c >= 'a' && c <= 'f' ? c-'a'+10 : -1;
}
static bool store(const Settings &next)
{
    nvs_handle_t nvs;
    if (nvs_open("tessera_eth", NVS_READWRITE, &nvs) != ESP_OK) return false;
    const bool saved = nvs_set_blob(nvs, "pair1", &next, sizeof(next)) == ESP_OK &&
                       nvs_commit(nvs) == ESP_OK;
    nvs_close(nvs);
    return saved;
}
}

void init()
{
    uint8_t mac[6];
    if (esp_read_mac(mac, ESP_MAC_ETH) != ESP_OK || api_crypto_init()) return;
    snprintf(hostname, sizeof(hostname),"tessera-%02x%02x%02x%02x%02x%02x",
             mac[0], mac[1], mac[2], mac[3], mac[4], mac[5]);
    available = true;
    nvs_handle_t nvs;
    if (nvs_open("tessera_eth", NVS_READONLY, &nvs) == ESP_OK) {
        size_t n = sizeof(config);
        if (nvs_get_blob(nvs, "pair1", &config, &n) != ESP_OK ||
            n != sizeof(config) || !paired(config) || config.enabled > 1) config = {};
        nvs_close(nvs);
    }
    if (config.enabled) eth_request(true, hostname, Port);
}

bool configure(const char *args)
{
    if (!available) return false;
    Settings next = config;
    bool valid = true;
    if (!strcmp(args,"FORGET")) next = {};
    else if (!strcmp(args,"ON") && paired(config)) next.enabled = 1;
    else if (!strcmp(args,"OFF")) next.enabled = 0;
    else if (!strncmp(args,"PAIR ",5) && strlen(args+5) == 64) {
        for (size_t i = 0; i < sizeof(next.key); ++i) {
            int a = nibble(args[5+2*i]), b = nibble(args[6+2*i]);
            if (a < 0 || b < 0) {valid = false; break;}
            next.key[i] = (a<<4) | b;
        }
        next.enabled = 1;
        valid = valid && paired(next);
    } else valid = false;
    const bool ok = valid && store(next);
    if (ok) {
        shutdown_link();
        config = next;
        eth_request(config.enabled, hostname, Port);
    }
    noise_wipe(&next, sizeof(next));
    return ok;
}

void describe(cJSON *info)
{
    cJSON *eth = cJSON_AddObjectToObject(info,"ethernet");
    if (!eth) return;
    char address[16]{};
    const uint32_t ip = eth_ip();
    if (ip) inet_ntop(AF_INET, &ip, address, sizeof(address));
    cJSON_AddStringToObject(eth,"name",hostname);
    cJSON_AddStringToObject(eth,"ip",address);
    cJSON_AddNumberToObject(eth,"port",Port);
    cJSON_AddBoolToObject(eth,"enabled",config.enabled);
    cJSON_AddBoolToObject(eth,"paired",paired(config));
    cJSON_AddStringToObject(eth,"state",available ? eth_state() : "initialization failed");
}

void usb_activity()
{
    usb_until = now_ms() + 3500;
    if (listener >= 0 || peer.present()) shutdown_link();
}

bool polling() { return config.enabled && now_ms() >= usb_until; }
bool active() { return peer.ready(); }
void reply(const char *data, size_t len) { peer.send_line(data, len); }

int read_line(uint8_t *buffer, size_t capacity)
{
    const uint32_t ip = eth_ip();
    const int64_t now = now_ms();
    if (ip != bound_ip && listener >= 0) shutdown_link();
    if (!ip || now < retry || !polling()) return 0;
    if (listener < 0) {
        listener = listen_on(ip);
        if (listener < 0) { retry = now + 1000; return 0; }
        bound_ip = ip;
    }
    if (!peer.present()) {
        const int fd = accept(listener, nullptr, nullptr);
        if (fd < 0) {
            if (errno != EAGAIN && errno != EWOULDBLOCK) { shutdown_link(); retry = now + 1000; }
            return 0;
        }
        const int one = 1;
        setsockopt(fd, IPPROTO_TCP, TCP_NODELAY, &one, sizeof(one));
        if (fcntl(fd, F_SETFL, O_NONBLOCK) < 0 || !peer.open(fd, config.key, now)) {
            ::close(fd);
            return 0;
        }
    }
    const int n = peer.receive(buffer, capacity, now);
    if (n < 0) retry = now + 200;
    return n;
}
} // namespace lan
