// =============================================================================
// Tappy Heroes Hub Simulator — Stub panel (replaces LovyanGFX on desktop)
// Same type name (LGFX) so LvglDisplayAdapter.h compiles unchanged.
// Only brightness is used by the display adapter on the desktop path.
// =============================================================================
#pragma once

#include <cstdint>

class LGFX {
public:
    LGFX() = default;

    void setBrightness(uint8_t brightness) { m_brightness = brightness; }
    uint8_t getBrightness() const { return m_brightness; }

    /// Energy-saving dim: adapter sets 0; simulator may darken the SDL window.
    bool isBacklightOff() const { return m_brightness == 0; }

private:
    uint8_t m_brightness = 240;
};
