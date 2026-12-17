# =============================================================================
# Tappy Heroes — Hub Window Simulator (desktop host for hub LVGL UI + live MQTT)
#
# Reuses hub scenes, LvglDisplayAdapter, HeroCatalog, assets, and
# TappyHeroesCoordinator. Connects to the same EMQX Cloud broker as the PWA.
#
#   cmake -S sim -B sim/build -DCMAKE_BUILD_TYPE=Release
#   cmake --build sim/build -j
#   HUB_MQTT_USERNAME=... HUB_MQTT_PASSWORD=... ./sim/build/tappyheroes_hub_sim
# =============================================================================
cmake_minimum_required(VERSION 3.16)
project(tappyheroes_hub_sim LANGUAGES C CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_C_STANDARD 99)

set(HUB_ROOT "${CMAKE_CURRENT_SOURCE_DIR}/../hub")
set(SIM_STUBS "${CMAKE_CURRENT_SOURCE_DIR}/stubs")
set(SIM_INCLUDE "${CMAKE_CURRENT_SOURCE_DIR}/include")

# ---- LVGL 8.4 ---------------------------------------------------------------
set(LV_CONF_PATH "${HUB_ROOT}/include/lv_conf.h" CACHE PATH "Path to lv_conf.h" FORCE)
set(ENV{LV_CONF_PATH} "${HUB_ROOT}/include/lv_conf.h")

include(FetchContent)
FetchContent_Declare(
    lvgl
    GIT_REPOSITORY https://github.com/lvgl/lvgl.git
    GIT_TAG        release/v8.4
    GIT_SHALLOW    TRUE
)
FetchContent_MakeAvailable(lvgl)
if(TARGET lvgl_examples)
    set_target_properties(lvgl_examples PROPERTIES EXCLUDE_FROM_ALL TRUE)
endif()
if(TARGET lvgl_demos)
    set_target_properties(lvgl_demos PROPERTIES EXCLUDE_FROM_ALL TRUE)
endif()

target_include_directories(lvgl PUBLIC "${HUB_ROOT}/include" "${SIM_STUBS}")
target_compile_definitions(lvgl PUBLIC LV_CONF_INCLUDE_SIMPLE TH_BUILD_DEV=1)

# ---- SDL2 -------------------------------------------------------------------
find_package(SDL2 REQUIRED)

# ---- Paho MQTT (SSL) --------------------------------------------------------
set(SIM_PAHO_LIBS "")
if(CMAKE_SYSTEM_NAME STREQUAL "Windows")
    # Cross-build: FetchContent Paho against the MinGW OpenSSL we install to PREFIX.
    set(PAHO_WITH_SSL ON CACHE BOOL "" FORCE)
    set(PAHO_BUILD_SHARED OFF CACHE BOOL "" FORCE)
    set(PAHO_BUILD_STATIC ON CACHE BOOL "" FORCE)
    set(PAHO_ENABLE_TESTING OFF CACHE BOOL "" FORCE)
    set(PAHO_BUILD_SAMPLES OFF CACHE BOOL "" FORCE)
    if(DEFINED MINGW_OPENSSL_ROOT)
        set(OPENSSL_ROOT_DIR "${MINGW_OPENSSL_ROOT}" CACHE PATH "" FORCE)
        set(OPENSSL_USE_STATIC_LIBS TRUE)
    endif()
    FetchContent_Declare(
        paho_mqtt_c
        GIT_REPOSITORY https://github.com/eclipse/paho.mqtt.c.git
        GIT_TAG        v1.3.13
        GIT_SHALLOW    TRUE
    )
    FetchContent_MakeAvailable(paho_mqtt_c)
    if(TARGET paho-mqtt3cs-static)
        set(SIM_PAHO_LIBS paho-mqtt3cs-static)
    elseif(TARGET paho-mqtt3cs)
        set(SIM_PAHO_LIBS paho-mqtt3cs)
    endif()
else()
    find_library(PAHO_MQTT3CS_LIB NAMES paho-mqtt3cs REQUIRED)
    set(SIM_PAHO_LIBS ${PAHO_MQTT3CS_LIB} ssl crypto pthread)
endif()

# ---- Hub assets + coordinator ----------------------------------------------
file(GLOB HUB_ASSET_SOURCES CONFIGURE_DEPENDS "${HUB_ROOT}/src/assets/*.c")

add_executable(tappyheroes_hub_sim
    src/main.cpp
    "${HUB_ROOT}/src/adapters/StaticHeroRegistry.cpp"
    "${HUB_ROOT}/src/app/RemoteDiagLog.cpp"
    "${HUB_ROOT}/src/app/TappyHeroesCoordinator.cpp"
    ${HUB_ASSET_SOURCES}
)

target_include_directories(tappyheroes_hub_sim PRIVATE
    "${SIM_STUBS}"
    "${SIM_INCLUDE}"
    "${HUB_ROOT}/include"
)

target_compile_definitions(tappyheroes_hub_sim PRIVATE
    TH_BUILD_DEV=1
    TH_HUB_SIM=1
    LV_CONF_INCLUDE_SIMPLE
)

if(MSVC)
    target_compile_options(tappyheroes_hub_sim PRIVATE $<$<COMPILE_LANGUAGE:CXX>:/FI"board/Log.h">)
else()
    target_compile_options(tappyheroes_hub_sim PRIVATE $<$<COMPILE_LANGUAGE:CXX>:-include;board/Log.h>)
endif()

if(TARGET lvgl::lvgl)
    set(_SIM_LVGL lvgl::lvgl)
else()
    set(_SIM_LVGL lvgl)
endif()

target_link_libraries(tappyheroes_hub_sim PRIVATE ${_SIM_LVGL} ${SIM_PAHO_LIBS})

if(CMAKE_SYSTEM_NAME STREQUAL "Windows")
    find_library(SIM_SDL2_LIB NAMES SDL2 HINTS ${SDL2_LIBDIR} ${CMAKE_PREFIX_PATH}/lib REQUIRED)
    find_library(SIM_SDL2MAIN_LIB NAMES SDL2main HINTS ${SDL2_LIBDIR} ${CMAKE_PREFIX_PATH}/lib REQUIRED)
    if(TARGET SDL2::SDL2)
        get_target_property(_sdl_inc SDL2::SDL2 INTERFACE_INCLUDE_DIRECTORIES)
        if(_sdl_inc)
            target_include_directories(tappyheroes_hub_sim PRIVATE ${_sdl_inc})
        endif()
    endif()
    target_link_libraries(tappyheroes_hub_sim PRIVATE
        -Wl,--start-group
        mingw32
        "${SIM_SDL2MAIN_LIB}"
        "${SIM_SDL2_LIB}"
        -Wl,--end-group
        imm32 winmm version setupapi ws2_32 crypt32
    )
    if(DEFINED MINGW_OPENSSL_ROOT)
        target_link_libraries(tappyheroes_hub_sim PRIVATE
            "${MINGW_OPENSSL_ROOT}/lib64/libssl.a"
            "${MINGW_OPENSSL_ROOT}/lib64/libcrypto.a"
        )
        target_include_directories(tappyheroes_hub_sim PRIVATE "${MINGW_OPENSSL_ROOT}/include")
    endif()
    # Paho's imported config asks for -lRpcRT4 (Windows case); MinGW ships librpcrt4.a.
    execute_process(COMMAND ${CMAKE_COMMAND} -E copy_if_different
        "/usr/x86_64-w64-mingw32/lib/librpcrt4.a"
        "${CMAKE_BINARY_DIR}/libRpcRT4.a")
    target_link_options(tappyheroes_hub_sim PRIVATE -mconsole "-L${CMAKE_BINARY_DIR}")
    target_link_libraries(tappyheroes_hub_sim PRIVATE rpcrt4)
else()
    if(TARGET SDL2::SDL2)
        target_link_libraries(tappyheroes_hub_sim PRIVATE SDL2::SDL2)
    else()
        target_include_directories(tappyheroes_hub_sim PRIVATE ${SDL2_INCLUDE_DIRS})
        target_link_libraries(tappyheroes_hub_sim PRIVATE ${SDL2_LIBRARIES})
    endif()
endif()

if(CMAKE_CXX_COMPILER_ID MATCHES "GNU|Clang")
    target_compile_options(tappyheroes_hub_sim PRIVATE -Wno-unused-parameter)
endif()

install(TARGETS tappyheroes_hub_sim RUNTIME DESTINATION bin)
message(STATUS "Hub simulator: LVGL UI + live MQTT (Paho) toward companion PWA")
