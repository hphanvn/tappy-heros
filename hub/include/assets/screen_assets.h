// =============================================================================
// Tappy Heroes — Hub Screen Background Graphics (Splash & Household Loading)
// Nest buddies live in nest_buddy_assets.h; 2.5D Pet plates live in /evo.
// =============================================================================
#pragma once

#include <lvgl.h>
#include "assets/nest_buddy_assets.h"

#ifdef __cplusplus
extern "C" {
#endif

// Legacy aliases — overlays / old snapshots referencing default buddy symbol.
#define img_hero_dragon_static img_hero_boy_primary
#define img_hero_dragon_stage1 img_hero_boy_primary

// Splash Screen Logo (480 x 320 px)
LV_IMG_DECLARE(img_tappy_heroes_splash);

// Loading / Household Board Screen Background (480 x 320 px)
LV_IMG_DECLARE(img_tappy_heroes_loading);

#ifdef __cplusplus
}
#endif

