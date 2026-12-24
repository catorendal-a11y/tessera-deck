/* GUITION JC1060P470C_I_W_Y. All driver setup and link changes happen away
 * from the USB console and LVGL. No Ethernet hardware is touched until opted in. */
#include "esp_eth.h"
#include "esp_eth_mac_esp.h"
#include "esp_eth_phy_ip101.h"
#include "esp_event.h"
#include "esp_netif.h"
#include "esp_log.h"
#include "mdns.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include <stdatomic.h>

static atomic_uint_least32_t address;
static atomic_bool wanted, fault, link;
static esp_eth_handle_t driver;
static const char *name;
static uint16_t port;
static TaskHandle_t worker;

static void changed(void *ctx, esp_event_base_t base, int32_t event, void *data)
{
    if (base == IP_EVENT && event == IP_EVENT_ETH_GOT_IP && atomic_load(&wanted))
        atomic_store(&address, ((ip_event_got_ip_t *)data)->ip_info.ip.addr);
    if (base == ETH_EVENT && event == ETHERNET_EVENT_CONNECTED) atomic_store(&link, true);
    if ((base == ETH_EVENT && (event == ETHERNET_EVENT_DISCONNECTED || event == ETHERNET_EVENT_STOP)) ||
        (base == IP_EVENT && event == IP_EVENT_ETH_LOST_IP)) {
        atomic_store(&address, 0);
        if (base == ETH_EVENT) atomic_store(&link, false);
    }
}

static esp_err_t install(void)
{
    esp_err_t r = esp_netif_init();
    if (r != ESP_OK) return r;
    r = esp_event_loop_create_default();
    if (r != ESP_OK && r != ESP_ERR_INVALID_STATE) return r;
    esp_netif_config_t net = ESP_NETIF_DEFAULT_ETH();
    esp_netif_t *iface = esp_netif_new(&net);
    if (!iface) return ESP_ERR_NO_MEM;
    esp_netif_set_hostname(iface, name);
    eth_esp32_emac_config_t emac = ETH_ESP32_EMAC_DEFAULT_CONFIG();
    emac.smi_gpio.mdc_num = 31;
    emac.smi_gpio.mdio_num = 52;
    emac.clock_config.rmii.clock_mode = EMAC_CLK_EXT_IN;
    emac.clock_config.rmii.clock_gpio = 50;
    eth_mac_config_t mc = ETH_MAC_DEFAULT_CONFIG();
    eth_phy_config_t pc = ETH_PHY_DEFAULT_CONFIG();
    pc.phy_addr = 1;
    pc.reset_gpio_num = 51;
    esp_eth_mac_t *mac = esp_eth_mac_new_esp32(&emac, &mc);
    esp_eth_phy_t *phy = esp_eth_phy_new_ip101(&pc);
    if (!mac || !phy) return ESP_ERR_NO_MEM;
    esp_eth_config_t config = ETH_DEFAULT_CONFIG(mac, phy);
    r = esp_eth_driver_install(&config, &driver);
    if (r != ESP_OK) return r;
    esp_eth_netif_glue_handle_t glue = esp_eth_new_netif_glue(driver);
    if (!glue) return ESP_ERR_NO_MEM;
    r = esp_netif_attach(iface, glue);
    if (r != ESP_OK) return r;
    r = esp_event_handler_register(ETH_EVENT, ESP_EVENT_ANY_ID, changed, NULL);
    if (r != ESP_OK) return r;
    r = esp_event_handler_register(IP_EVENT, ESP_EVENT_ANY_ID, changed, NULL);
    if (r != ESP_OK) return r;
    // Manual address and DHCP still work if there is not enough memory for discovery.
    if (mdns_init() == ESP_OK && mdns_hostname_set(name) == ESP_OK)
        mdns_service_add(name, "_tessera", "_tcp", port, NULL, 0);
    return ESP_OK;
}

static void run(void *unused)
{
    esp_err_t r = install();
    if (r != ESP_OK) {
        ESP_LOGE("ethernet", "IP101 setup: %s", esp_err_to_name(r));
        atomic_store(&fault, true);
        // Keep the task handle valid. Hardware failure cannot take the USB path down.
        for (;;) ulTaskNotifyTake(pdTRUE, portMAX_DELAY);
    }
    bool running = false;
    for (;;) {
        bool on = atomic_load(&wanted);
        if (running != on) {
            r = on ? esp_eth_start(driver) : esp_eth_stop(driver);
            atomic_store(&fault, r != ESP_OK);
            if (r == ESP_OK) running = on;
        }
        ulTaskNotifyTake(pdTRUE, running == on ? portMAX_DELAY : pdMS_TO_TICKS(5000));
    }
}

void eth_request(bool on, const char *hostname, uint16_t service_port)
{
    atomic_store(&wanted, on);
    if (!on) atomic_store(&address, 0);
    if (worker) xTaskNotifyGive(worker);
    else if (on) {
        name = hostname;
        port = service_port;
        if (xTaskCreate(run, "tessera_eth", 6144, NULL, 3, &worker) != pdPASS)
            atomic_store(&fault, true);
    }
}

uint32_t eth_ip(void) { return atomic_load(&address); }
const char *eth_state(void)
{
    if (!atomic_load(&wanted)) return "off";
    if (atomic_load(&fault)) return "driver error";
    if (eth_ip()) return "ready";
    return atomic_load(&link) ? "waiting for DHCP" : "waiting for cable";
}
