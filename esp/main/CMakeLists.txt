idf_build_get_property(target IDF_TARGET)
if(target STREQUAL "esp32s3")
    set(board tessera_s3_board)
else()
    set(board espressif__esp32_p4_function_ev_board)
    set(lan_deps esp_eth esp_netif esp_event lwip espressif__ip101 espressif__mdns)
endif()

if(CONFIG_TESSERA_BOARD_P4_GUITION AND NOT CONFIG_ESP32P4_SELECTS_REV_LESS_V3)
    set(lan_src lan/driver.c lan/session.cpp lan/ethernet.cpp api/api_crypto.c api/api_noise.c)
endif()

idf_component_register(
    SRCS
        ${lan_src}
        "main.cpp"
        "time_service.c"
        "deck_model.c"
        "deck_images.cpp"
        "ui/ui.cpp"
        "ui/fonts/deck_lucide_60.c"
        "ui/fonts/fq_dejavu_16.c"
        "ui/fonts/fq_dejavu_20.c"
        "ui/fonts/fq_dejavu_24.c"
        "ui/fonts/fq_dejavu_28.c"
        "ui/fonts/fq_dejavu_bold_20.c"
        "ui/fonts/fq_dejavu_bold_24.c"
        "ui/fonts/fq_dejavu_bold_28.c"
        "ui/fonts/fq_dejavu_bold_40.c"
    INCLUDE_DIRS
        "."
        "ui"
        "compat"
        "api"
        "../managed_components/lvgl__lvgl"
    REQUIRES
        ${board}
        lvgl__lvgl
        espressif__cjson
        esp_timer
        esp_app_format
        nvs_flash
        mbedtls
        ${lan_deps}
        bootloader_support
        app_update
        spiffs
        esp_driver_usb_serial_jtag
        esp_driver_uart
)

if(lan_src)
    target_compile_definitions(${COMPONENT_LIB} PRIVATE TESSERA_ETHERNET=1)
endif()

# The USB console's "is a host connected?" goes through main.cpp, which does not believe a millisecond of "no".
if(NOT CONFIG_ESP_CONSOLE_UART)
    target_link_libraries(${COMPONENT_LIB} INTERFACE "-Wl,--wrap=usb_serial_jtag_is_connected")
endif()

