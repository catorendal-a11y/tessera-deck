cmake_minimum_required(VERSION 3.20)
project(tessera_native LANGUAGES C CXX)
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_C_STANDARD 11)
get_filename_component(ROOT "../../esp" ABSOLUTE)
set(LVGL "${ROOT}/managed_components/lvgl__lvgl")
if(NOT EXISTS "${LVGL}/src")
  message(FATAL_ERROR "esp/managed_components/ is missing. Build the firmware once (cd esp, idf.py -B build/idf6 build) so ESP-IDF downloads LVGL and cJSON.")
endif()
file(GLOB_RECURSE LV_SOURCES "${LVGL}/src/*.c")
add_library(lvgl_native STATIC ${LV_SOURCES})
target_include_directories(lvgl_native PUBLIC "${CMAKE_CURRENT_SOURCE_DIR}" "${LVGL}" "${LVGL}/include")
target_compile_definitions(lvgl_native PUBLIC LV_CONF_INCLUDE_SIMPLE=1 LV_USE_LZ4_INTERNAL=1)
add_executable(test_ui test_ui.cpp "${ROOT}/main/deck_model.c" "${ROOT}/main/deck_images.cpp"
  "${ROOT}/managed_components/espressif__cjson/cJSON/cJSON.c" "${ROOT}/main/ui/ui.cpp"
  "${ROOT}/main/ui/fonts/deck_lucide_60.c" "${ROOT}/main/ui/fonts/fq_dejavu_16.c"
  "${ROOT}/main/ui/fonts/fq_dejavu_20.c" "${ROOT}/main/ui/fonts/fq_dejavu_24.c"
  "${ROOT}/main/ui/fonts/fq_dejavu_28.c" "${ROOT}/main/ui/fonts/fq_dejavu_bold_20.c"
  "${ROOT}/main/ui/fonts/fq_dejavu_bold_24.c" "${ROOT}/main/ui/fonts/fq_dejavu_bold_28.c" "${ROOT}/main/ui/fonts/fq_dejavu_bold_40.c")
target_include_directories(test_ui PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}" "${ROOT}/main"
  "${ROOT}/managed_components/espressif__cjson/cJSON")
target_link_libraries(test_ui PRIVATE lvgl_native)
target_compile_options(test_ui PRIVATE -UNDEBUG)
# cJSON gets the firmware's nesting limit, so test_ui checks the depth the panel really accepts.
file(STRINGS "${ROOT}/sdkconfig.defaults" CJSON_LIMIT_LINE REGEX "^CONFIG_CJSON_NESTING_LIMIT=")
if(NOT CJSON_LIMIT_LINE)
  message(FATAL_ERROR "esp/sdkconfig.defaults must set CONFIG_CJSON_NESTING_LIMIT")
endif()
string(REGEX REPLACE "^CONFIG_CJSON_NESTING_LIMIT=" "" CJSON_LIMIT "${CJSON_LIMIT_LINE}")
target_compile_definitions(test_ui PRIVATE CJSON_NESTING_LIMIT=${CJSON_LIMIT})

# Draws screens for tools/render_screens.py; not part of the tests.
get_target_property(UI_SOURCES test_ui SOURCES)
list(REMOVE_ITEM UI_SOURCES test_ui.cpp)
add_executable(render_screens render_screens.cpp ${UI_SOURCES})
target_include_directories(render_screens PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}" "${ROOT}/main"
  "${ROOT}/managed_components/espressif__cjson/cJSON")
target_link_libraries(render_screens PRIVATE lvgl_native)
# Plays the panel for tests/cache_bench.py; not part of the tests.
add_executable(cache_bench cache_bench.cpp ${UI_SOURCES})
target_include_directories(cache_bench PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}" "${ROOT}/main"
  "${ROOT}/managed_components/espressif__cjson/cJSON")
target_link_libraries(cache_bench PRIVATE lvgl_native)

# Exercise the exact firmware crypto and encrypted session using a local socket pair.
option(TESSERA_LAN_TESTS "Build the ESP-IDF 6.1 LAN test peer" OFF)
if(TESSERA_LAN_TESTS)
  set(TFPSA "$ENV{IDF_PATH}/components/mbedtls/mbedtls/tf-psa-crypto")
  set(ENABLE_PROGRAMS OFF CACHE BOOL "" FORCE)
  set(ENABLE_TESTING OFF CACHE BOOL "" FORCE)
  set(GEN_FILES OFF CACHE BOOL "" FORCE)
  set(TF_PSA_CRYPTO_FATAL_WARNINGS OFF CACHE BOOL "" FORCE)
  add_subdirectory("${TFPSA}" tfpsacrypto EXCLUDE_FROM_ALL)
  target_include_directories(builtin PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/tfpsa_shim")
  add_executable(lan_peer lan_peer.cpp "${ROOT}/main/lan/session.cpp" "${ROOT}/main/api/api_crypto.c" "${ROOT}/main/api/api_noise.c")
  target_include_directories(lan_peer PRIVATE "${ROOT}/main" "${ROOT}/main/api")
  target_link_libraries(lan_peer PRIVATE tfpsacrypto)
  target_compile_options(lan_peer PRIVATE -UNDEBUG)
endif()
