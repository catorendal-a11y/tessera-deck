// Loopback peer for lan_interop.py. Uses the identical C++ reader and PSA/Noise
// implementation as the board, with an inherited connected socket (no listener).
#include "lan/session.h"
#include "api_crypto.h"
#include <cassert>
#include <chrono>
#include <cstdlib>
#include <cstring>
#include <unistd.h>

static int64_t now_ms() {
    using namespace std::chrono;
    return duration_cast<milliseconds>(steady_clock::now().time_since_epoch()).count();
}

int main(int argc, char **argv)
{
    assert(argc == 2 && !api_crypto_init());
    lan::Session link;
    uint8_t test_key[32];
    for (int i=0; i<32; ++i) test_key[i] = i+1;
    assert(link.open(atoi(argv[1]), test_key, now_ms()));
    uint8_t input[1100];
    while (link.present()) {
        int count = link.receive(input, sizeof(input), now_ms());
        if (count < 0) break;
        if (!count) {usleep(1000);continue;}
        assert(input[count-1] == '\n');
        input[count-1] = 0;
        const char *line = reinterpret_cast<char *>(input);
        const char *reply = line;
        if (!strcmp(line, "{\"cmd\":\"get_info\"}"))
            reply = R"({"type":"info","boardId":"tessera-p4-v3","protocol":4,"ethernet":{"name":"tessera-010203040506"},"imgAck":1})";
        if (!strcmp(line,"AD_PING")) reply="AD_PONG";
        if (!strcmp(line,"AD_CFG_END")) reply="AD_CFG_END OK 18";
        if (!strcmp(line,"AD_VIEW keys")) reply=R"({"type":"deck_event","id":7,"button":2,"label":"New tab"})";
        if (!link.send_line(reply, strlen(reply))) break;
    }
    link.close_link();
}
