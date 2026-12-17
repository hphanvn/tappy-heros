// =============================================================================
// Tappy Heroes — Board: LVGL PSRAM-First Custom Memory Allocator
// Pure C99 & C++17 compatible (included directly by LVGL C sources via lv_conf.h).
// Keeps internal DRAM free for MQTTS TLS / Wi-Fi / FreeRTOS stacks.
// =============================================================================
#ifndef TH_BOARD_LVGL_MEM_H
#define TH_BOARD_LVGL_MEM_H

#include <stddef.h>
#include <stdlib.h>

#if (defined(ARDUINO_ARCH_ESP32) || defined(ESP_PLATFORM)) && !defined(TH_HUB_SIM)
#include <esp_heap_caps.h>

static inline void* th_lv_malloc(size_t size) {
    if (size == 0) {
        size = 1;
    }
    void* ptr = heap_caps_malloc(size, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
    if (!ptr) {
        ptr = malloc(size);
    }
    return ptr;
}

static inline void* th_lv_realloc(void* ptr, size_t size) {
    if (!ptr) {
        return th_lv_malloc(size);
    }
    if (size == 0) {
        free(ptr);
        return NULL;
    }
    void* next = heap_caps_realloc(ptr, size, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
    if (!next) {
        next = realloc(ptr, size);
    }
    return next;
}

static inline void th_lv_free(void* ptr) {
    free(ptr);
}

#else

#define th_lv_malloc  malloc
#define th_lv_realloc realloc
#define th_lv_free    free

#endif

#endif // TH_BOARD_LVGL_MEM_H
