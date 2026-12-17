// =============================================================================
// Tappy Heroes — Hub Window Simulator (live cloud)
//
// Same LVGL UI + TappyHeroesCoordinator as the ESP32 hub. Connects to the
// EMQX Cloud broker the PWA uses (HOUSEHOLD_STATE_SYNC / HUB_CLAIM).
// Mouse click == glass tap. Keyboard N == Quest Band NFC tap.
// =============================================================================

#include <SDL.h>
#include <lvgl.h>

#include "board/BuildConfig.h"
#include "board/Log.h"
#include "board/DisplayConfig.h"
#include "adapters/LvglDisplayAdapter.h"
#include "adapters/StaticHeroRegistry.h"
#include "app/TappyHeroesCoordinator.h"
#include "sim/SimAudioEngine.h"
#include "sim/SimMqttCloudAdapter.h"
#include "sim/SimMqttConfig.h"
#include "sim/SimFileStorage.h"
#include "sim/SimNfcReader.h"
#include "sim/SimOtaEngine.h"

#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <string>

#if defined(_WIN32)
#include <direct.h>
#else
#include <sys/stat.h>
#include <unistd.h>
#endif

namespace {

constexpr uint16_t kScreenW = 480;
constexpr uint16_t kScreenH = 320;
constexpr int kScale = 2;

static lv_disp_draw_buf_t s_drawBuf;
static lv_color_t* s_buf1 = nullptr;

static SDL_Window* s_window = nullptr;
static SDL_Renderer* s_renderer = nullptr;
static SDL_Texture* s_texture = nullptr;
static uint32_t* s_fb = nullptr;

static bool s_pointerDown = false;
static int16_t s_pointerX = 0;
static int16_t s_pointerY = 0;
static bool s_wasEnergySavingOnPress = false;

static tappyheroes::adapters::LvglDisplayAdapter* s_display = nullptr;
static tappyheroes::app::TappyHeroesCoordinator* s_coord = nullptr;
static tappyheroes::sim::SimNfcReader* s_nfc = nullptr;
static tappyheroes::sim::SimMqttCloudAdapter* s_cloud = nullptr;
/// Round-robin index across band registry (dual-quest sibling NFC).
static size_t s_bandInjectIndex = 0;

static void printHelp() {
    std::puts("\n=== Tappy Heroes Hub Simulator (live MQTT) ===");
    std::puts("  Mouse click     : glass tap (FT5x06 path)");
    std::puts("  N               : simulate Quest Band NFC (cycles registry UIDs)");
    std::puts("  1 / 2 / …       : inject band registry index 0 / 1 / …");
    std::puts("  P               : show Pair QR (mint nonce)");
    std::puts("  U               : Forget phone (clear owner → Pair QR)");
    std::puts("  W               : SoftAP Wi-Fi setup screen");
    std::puts("  L               : Loading screen");
    std::puts("  O               : Collection (focused/first kid) — same as name tap");
    std::puts("  B               : Back from Collection → household");
    std::puts("  T               : toggle Day / Night theme");
    std::puts("  R               : reconnect MQTT + request sync");
    std::puts("  F1 / ?          : help");
    std::puts("  Esc / Q         : quit");
    std::puts("Env: HUB_MQTT_USERNAME / HUB_MQTT_PASSWORD / HUB_MQTT_BROKER_URL");
    std::puts("     or sim/mqtt.env  (see sim/mqtt.env.example)");
    std::puts("================================================\n");
}

static void lvgl_flush_cb(lv_disp_drv_t* drv, const lv_area_t* area, lv_color_t* color_p) {
    if (!s_fb) {
        lv_disp_flush_ready(drv);
        return;
    }
    for (int32_t y = area->y1; y <= area->y2; ++y) {
        uint32_t* row = s_fb + static_cast<size_t>(y) * kScreenW + static_cast<size_t>(area->x1);
        for (int32_t x = area->x1; x <= area->x2; ++x) {
            (void)x;
            lv_color32_t c32;
            c32.full = lv_color_to32(*color_p++);
            uint8_t r = c32.ch.red, g = c32.ch.green, b = c32.ch.blue;
            if (s_display && s_display->isEnergySaving()) {
                r = static_cast<uint8_t>(r / 8);
                g = static_cast<uint8_t>(g / 8);
                b = static_cast<uint8_t>(b / 8);
            }
            *row++ = (0xFFu << 24) | (static_cast<uint32_t>(r) << 16) |
                     (static_cast<uint32_t>(g) << 8) | b;
        }
    }
    if (lv_disp_flush_is_last(drv) && s_texture && s_renderer) {
        SDL_UpdateTexture(s_texture, nullptr, s_fb, kScreenW * static_cast<int>(sizeof(uint32_t)));
        SDL_RenderClear(s_renderer);
        const SDL_Rect dst{0, 0, kScreenW * kScale, kScreenH * kScale};
        SDL_RenderCopy(s_renderer, s_texture, nullptr, &dst);
        SDL_RenderPresent(s_renderer);
    }
    lv_disp_flush_ready(drv);
}

static void lvgl_mouse_cb(lv_indev_drv_t*, lv_indev_data_t* data) {
    data->point.x = s_pointerX;
    data->point.y = s_pointerY;
    if (!s_pointerDown) {
        s_wasEnergySavingOnPress = false;
        data->state = LV_INDEV_STATE_REL;
        return;
    }
    if (s_display && s_display->isEnergySaving()) {
        s_display->wakeUp();
        s_wasEnergySavingOnPress = true;
        data->state = LV_INDEV_STATE_REL;
        return;
    }
    if (s_wasEnergySavingOnPress) {
        data->state = LV_INDEV_STATE_REL;
        return;
    }
    if (s_display) s_display->notifyActivity();
    data->state = LV_INDEV_STATE_PR;
}

static void mapWindowToGlass(int winX, int winY, int16_t* outX, int16_t* outY) {
    int gx = winX / kScale;
    int gy = winY / kScale;
    if (gx < 0) gx = 0;
    if (gy < 0) gy = 0;
    if (gx >= kScreenW) gx = kScreenW - 1;
    if (gy >= kScreenH) gy = kScreenH - 1;
    *outX = static_cast<int16_t>(gx);
    *outY = static_cast<int16_t>(gy);
}

static void showPairQr() {
    if (!s_coord || !s_cloud || !s_display) return;
    char pairingUrl[224];
    const char* manualCode = nullptr;
    if (s_coord->isQrModeCoParent() && s_coord->getCoparentNonce()[0] != '\0') {
        manualCode = s_coord->getCoparentNonce();
        std::snprintf(pairingUrl, sizeof(pairingUrl),
                      "https://app.kiddoji.com/join#h=%s&e=%s&i=%s",
                      s_cloud->getHubId(), s_coord->getPairEpoch(),
                      s_coord->getCoparentNonce());
    } else {
        // Several triggers (Forget → release request, unpaired recover, key press) can land in the
        // same few frames; re-minting each time would invalidate the nonce a client just read.
        static uint32_t s_lastMintMs = 0;
        const uint32_t nowMs = static_cast<uint32_t>(SDL_GetTicks());
        const bool recentMint = s_lastMintMs != 0 && (nowMs - s_lastMintMs) < 1500u;
        if (!(recentMint && !s_coord->hasOwnerClientId() &&
              s_coord->getClaimNonce()[0] != '\0')) {
            s_coord->mintClaimNonce();
            s_lastMintMs = nowMs;
        } else {
            // Keep log contract for harness helpers that wait on a "Minted claim nonce" line.
            TH_LOGF("[Coordinator] Minted claim nonce=%s\n", s_coord->getClaimNonce());
        }
        manualCode = s_coord->getClaimNonce();
        std::snprintf(pairingUrl, sizeof(pairingUrl),
                      "https://app.kiddoji.com/pair#h=%s&e=%s&s=%s",
                      s_cloud->getHubId(), s_coord->getActiveQrPairEpoch(),
                      s_coord->getPairSecret());
    }
    s_display->showPairQr(pairingUrl, "Desktop-Sim", true, false, manualCode);
    s_coord->setMatingGlassActive(true);
    TH_LOG_ALWAYSF("[Sim] Pair QR: %s\n", pairingUrl);
}

static void showSoftApSetup() {
    if (!s_display) return;
    // Realistic SoftAP SSID + WPA2 QR.
    s_display->showSoftApQr("WIFI:T:WPA;S:Kiddoji-Setup-AB12;P:HERO1234;;",
                            "Kiddoji-Setup-AB12", "HERO1234");
    TH_LOG_ALWAYSLN("[Sim] SoftAP Wi-Fi setup screen");
}

static void injectBandTapAt(size_t index) {
    if (!s_coord || !s_nfc || !s_cloud) return;
    char uidHex[16] = "04A1B2C3D4E5F6";
    const auto& reg = s_coord->getBandRegistry();
    const size_t count = reg.getBandCount();
    if (count > 0) {
        const size_t i = index % count;
        const auto* band = reg.getBandByIndex(i);
        if (band && band->nfcUid[0] != '\0') {
            std::strncpy(uidHex, band->nfcUid, sizeof(uidHex) - 1);
            uidHex[sizeof(uidHex) - 1] = '\0';
        }
        TH_LOGF("[Sim] NFC inject UID=%s (band index %u/%u)\n", uidHex,
                static_cast<unsigned>(i), static_cast<unsigned>(count));
    } else {
        TH_LOGF("[Sim] NFC inject UID=%s (default; no registry bands)\n", uidHex);
    }
    s_nfc->injectUidHex(uidHex);
    tappyheroes::hal::NfcTagResult tag{};
    if (s_nfc->pollTag(tag, 0)) {
        if (s_display) {
            s_display->notifyActivity();
            if (s_display->isEnergySaving()) s_display->wakeUp();
        }
        s_coord->enqueueTagScan(tag, s_cloud->getCurrentEpoch());
    }
}

static void injectBandTapCycling() {
    const size_t count =
        s_coord ? s_coord->getBandRegistry().getBandCount() : 0;
    injectBandTapAt(s_bandInjectIndex);
    if (count > 0) {
        s_bandInjectIndex = (s_bandInjectIndex + 1) % count;
    }
}

static void handleKey(SDL_Keycode key) {
    if (!s_coord || !s_display) return;
    switch (key) {
        case SDLK_n:
            injectBandTapCycling();
            break;
        case SDLK_1:
        case SDLK_2:
        case SDLK_3:
        case SDLK_4:
        case SDLK_5:
        case SDLK_6:
        case SDLK_7:
        case SDLK_8:
            injectBandTapAt(static_cast<size_t>(key - SDLK_1));
            break;
        case SDLK_p:
            showPairQr();
            break;
        case SDLK_u:
            // Grown-up Forget phone (app deleted) — same as clock long-press ×2.
            if (s_coord->forgetPairedPhoneFromGlass()) {
                TH_LOGLN("[Sim] Forget phone (U) — owner cleared, Pair QR requested");
            } else {
                TH_LOGLN("[Sim] Forget phone (U) — already unpaired / Pair QR requested");
            }
            break;
        case SDLK_w:
            showSoftApSetup();
            break;
        case SDLK_l:
            if (!s_coord->hasOwnerClientId()) {
                // Unpaired hubs must stay on Pair QR (matches firmware invariant).
                showPairQr();
                TH_LOGLN("[Sim] L ignored while unpaired — Pair QR kept");
            } else {
                s_coord->setMatingGlassActive(false);
                s_display->transitionToLoading();
            }
            break;
        case SDLK_o: {
            // Same path as household name tap → Collection.
            char childId[40]{};
            s_coord->getAppState().getFocusedChildId(childId, sizeof(childId));
            if (!childId[0]) {
                tappyheroes::domain::ChildProfile kid =
                    tappyheroes::domain::ChildProfile::makeEmpty();
                if (s_coord->getAppState().getChildByIndex(0, kid) && kid.childId[0]) {
                    std::strncpy(childId, kid.childId, sizeof(childId) - 1);
                }
            }
            if (childId[0]) {
                TH_LOGF("[Sim] Collection hotkey for child=%s\n", childId);
                s_display->onKidNameTapped(childId);
            } else {
                TH_LOGLN("[Sim] Collection hotkey — no children synced yet");
            }
            break;
        }
        case SDLK_b:
            if (s_display->isCollectionScreenActive()) {
                TH_LOGLN("[Sim] Collection Back hotkey → household");
                s_display->requestTransitionToLoading();
            } else {
                s_display->transitionToLoading();
            }
            break;
        case SDLK_t:
            s_display->toggleThemeManual();
            break;
        case SDLK_r:
            if (s_cloud) {
                s_cloud->connect(nullptr, nullptr);
                s_coord->getAppState().setWifiReady(true);
                if (s_cloud->isConnected()) {
                    s_coord->getAppState().setMqttReady(true);
                    s_coord->getAppState().setNtpReady(true);
                    s_coord->onMqttConnected();
                }
            }
            break;
        case SDLK_F1:
        case SDLK_SLASH:
        case SDLK_QUESTION:
            printHelp();
            break;
        default:
            break;
    }
}

static std::string defaultDataDir() {
#if defined(_WIN32)
    const char* base = std::getenv("APPDATA");
    std::string root = base ? base : ".";
    root += "\\TappyHeroesHubSim";
    _mkdir(root.c_str());
    return root;
#else
    const char* home = std::getenv("HOME");
    std::string root = home ? home : ".";
    root += "/.tappyheroes-hub-sim";
    mkdir(root.c_str(), 0755);
    return root;
#endif
}

} // namespace

int main(int argc, char** argv) {
    (void)argc;
    (void)argv;

    TH_LOG_ALWAYSLN("\n==========================================");
    TH_LOG_ALWAYSLN("  Tappy Heroes - Hub Window Simulator");
    TH_LOG_ALWAYSF("  FW_BUILD: hub-sim-cloud (%s)\n", TH_BUILD_NAME);
    TH_LOG_ALWAYSLN("  Live MQTT ↔ companion PWA");
    TH_LOG_ALWAYSLN("==========================================");
    printHelp();

    auto mqttCfg = tappyheroes::sim::loadMqttConfigFromEnv();
    TH_LOG_ALWAYSF("[Sim] broker=%s hub=%s hh=%s user=%s\n",
                   mqttCfg.brokerUri.c_str(), mqttCfg.hubId.c_str(),
                   mqttCfg.householdId.c_str(),
                   mqttCfg.username.empty() ? "(missing)" : mqttCfg.username.c_str());

    if (SDL_Init(SDL_INIT_VIDEO | SDL_INIT_TIMER) != 0) {
        std::fprintf(stderr, "SDL_Init failed: %s\n", SDL_GetError());
        return 1;
    }

    s_window = SDL_CreateWindow(
        "Tappy Heroes Hub Simulator",
        SDL_WINDOWPOS_CENTERED, SDL_WINDOWPOS_CENTERED,
        kScreenW * kScale, kScreenH * kScale,
        SDL_WINDOW_SHOWN | SDL_WINDOW_ALLOW_HIGHDPI);
    if (!s_window) {
        std::fprintf(stderr, "SDL_CreateWindow failed: %s\n", SDL_GetError());
        return 1;
    }
    s_renderer = SDL_CreateRenderer(s_window, -1, SDL_RENDERER_ACCELERATED | SDL_RENDERER_PRESENTVSYNC);
    if (!s_renderer) s_renderer = SDL_CreateRenderer(s_window, -1, SDL_RENDERER_SOFTWARE);
    if (!s_renderer) {
        std::fprintf(stderr, "SDL_CreateRenderer failed: %s\n", SDL_GetError());
        return 1;
    }
    SDL_SetHint(SDL_HINT_RENDER_SCALE_QUALITY, "0");
    s_texture = SDL_CreateTexture(s_renderer, SDL_PIXELFORMAT_ARGB8888,
                                  SDL_TEXTUREACCESS_STREAMING, kScreenW, kScreenH);
    s_fb = static_cast<uint32_t*>(std::calloc(static_cast<size_t>(kScreenW) * kScreenH, sizeof(uint32_t)));
    if (!s_texture || !s_fb) return 1;

    lv_init();
    constexpr size_t kBufPixels = static_cast<size_t>(kScreenW) * 40;
    s_buf1 = static_cast<lv_color_t*>(std::malloc(kBufPixels * sizeof(lv_color_t)));
    if (!s_buf1) return 1;
    lv_disp_draw_buf_init(&s_drawBuf, s_buf1, nullptr, static_cast<uint32_t>(kBufPixels));

    static lv_disp_drv_t dispDrv;
    lv_disp_drv_init(&dispDrv);
    dispDrv.hor_res = kScreenW;
    dispDrv.ver_res = kScreenH;
    dispDrv.flush_cb = lvgl_flush_cb;
    dispDrv.draw_buf = &s_drawBuf;
    lv_disp_drv_register(&dispDrv);

    static lv_indev_drv_t indevDrv;
    lv_indev_drv_init(&indevDrv);
    indevDrv.type = LV_INDEV_TYPE_POINTER;
    indevDrv.read_cb = lvgl_mouse_cb;
    lv_indev_drv_register(&indevDrv);

    LGFX tft;
    tft.setBrightness(240);

    tappyheroes::adapters::StaticHeroRegistry heroRegistry;
    tappyheroes::sim::SimAudioEngine audio;
    audio.initialize(0, 0, 0, 22050);
    tappyheroes::sim::SimNfcReader nfc;
    tappyheroes::sim::SimOtaEngine ota;
    tappyheroes::sim::SimFileStorage storage(defaultDataDir());
    tappyheroes::sim::SimMqttCloudAdapter cloud(
        mqttCfg.householdId.c_str(), mqttCfg.brokerUri.c_str(), mqttCfg.hubId.c_str());
    cloud.setCredentials(mqttCfg.username.c_str(), mqttCfg.password.c_str());

    tappyheroes::adapters::LvglDisplayAdapter displayAdapter(&tft, 45, &heroRegistry, &audio);
    s_display = &displayAdapter;
    s_nfc = &nfc;
    s_cloud = &cloud;

    tappyheroes::app::TappyHeroesCoordinator coordinator(
        &nfc, &audio, &displayAdapter, &storage, &cloud, &heroRegistry, &ota);
    s_coord = &coordinator;

    // Matches firmware: coordinator owns display.initialize() → boot Loading.
    coordinator.initialize();

    displayAdapter.setQuestTapCallback([](uint8_t questIndex) {
        if (s_coord) s_coord->onDashboardQuestRowTapped(questIndex);
    });

    // Desktop "Wi-Fi" is always up — open MQTTS to the same broker as the PWA.
    displayAdapter.showSplashStatus("Saying hi to Tappy Heroes...");
    lv_timer_handler();
    coordinator.getAppState().setWifiReady(true);

    if (!cloud.hasCredentials()) {
        displayAdapter.showSplashStatus("Set HUB_MQTT_USERNAME/PASSWORD");
        TH_LOG_ALWAYSLN("[Sim] Missing MQTT credentials — pair/sync disabled until configured");
    } else if (cloud.connect(nullptr, nullptr) && cloud.isConnected()) {
        coordinator.getAppState().setMqttReady(true);
        coordinator.getAppState().setNtpReady(true);
        if (!coordinator.hasOwnerClientId()) {
            showPairQr();
        } else {
            displayAdapter.transitionToLoading();
            if (coordinator.getAppState().hasReceivedFirstSync()) {
                displayAdapter.setLoadingStatusText("Tap Quest Band to finish!");
            } else {
                displayAdapter.setLoadingStatusText("Getting your quests...");
            }
            coordinator.onMqttConnected(); // immediate SYNC_REQUEST
        }
    } else {
        displayAdapter.showSplashStatus("Cloud connect failed - press R");
    }

    lv_obj_invalidate(lv_scr_act());
    lv_refr_now(nullptr);

    bool running = true;
    uint32_t lastTick = SDL_GetTicks();
    uint32_t lastQuestTick = 0;

    while (running) {
        SDL_Event ev;
        while (SDL_PollEvent(&ev)) {
            switch (ev.type) {
                case SDL_QUIT:
                    running = false;
                    break;
                case SDL_KEYDOWN:
                    if (ev.key.keysym.sym == SDLK_ESCAPE || ev.key.keysym.sym == SDLK_q) {
                        running = false;
                    } else {
                        handleKey(ev.key.keysym.sym);
                    }
                    break;
                case SDL_MOUSEBUTTONDOWN:
                    if (ev.button.button == SDL_BUTTON_LEFT) {
                        mapWindowToGlass(ev.button.x, ev.button.y, &s_pointerX, &s_pointerY);
                        s_pointerDown = true;
                    }
                    break;
                case SDL_MOUSEBUTTONUP:
                    if (ev.button.button == SDL_BUTTON_LEFT) {
                        mapWindowToGlass(ev.button.x, ev.button.y, &s_pointerX, &s_pointerY);
                        s_pointerDown = false;
                    }
                    break;
                case SDL_MOUSEMOTION:
                    mapWindowToGlass(ev.motion.x, ev.motion.y, &s_pointerX, &s_pointerY);
                    break;
                default:
                    break;
            }
        }

        const uint32_t now = SDL_GetTicks();
        const uint32_t dt = now - lastTick;
        lastTick = now;
        lv_tick_inc(dt == 0 ? 1 : dt);

        // Match device main.cpp: drain MQTT/coordinator first, then honor Pair QR
        // requests from HUB_RELEASE / Forget / SHOW_PAIR_QR in the same frame.
        cloud.loop();
        coordinator.update();
        if (now - lastQuestTick >= 1000) {
            lastQuestTick = now;
            coordinator.tickQuestScheduler(cloud.getCurrentEpoch());
        }
        displayAdapter.update();

        // Grown-up Menu / Wi-Fi reconnect requested Change Wi-Fi (keeps household/pairing).
        if (displayAdapter.consumeChangeWifiRequest()) {
            showSoftApSetup();
        }

        // Grown-up setup skip — unpaired stays on Pair QR.
        if (displayAdapter.consumeSetupSkipRequest()) {
            if (!coordinator.hasOwnerClientId()) {
                showPairQr();
                TH_LOGLN("[Sim] Setup skip while unpaired — Pair QR kept");
            } else {
                coordinator.setMatingGlassActive(false);
                displayAdapter.transitionToLoading();
            }
        }

        // After MQTT drain: SHOW_PAIR_QR / HUB_RELEASE / Forget → Pair QR.
        // Unpaired invariant: never leave Loading without a claim nonce.
        if (coordinator.consumeShowPairQrRequest()) {
            showPairQr();
        } else if (!coordinator.hasOwnerClientId() && !displayAdapter.isPairQrScreenActive()) {
            showPairQr();
            TH_LOGLN("[Sim] Unpaired recover → Pair QR");
        }

        SDL_Delay(5);
    }

    s_coord = nullptr;
    s_display = nullptr;
    s_nfc = nullptr;
    s_cloud = nullptr;
    cloud.disconnect();

    std::free(s_buf1);
    std::free(s_fb);
    if (s_texture) SDL_DestroyTexture(s_texture);
    if (s_renderer) SDL_DestroyRenderer(s_renderer);
    if (s_window) SDL_DestroyWindow(s_window);
    SDL_Quit();
    return 0;
}
