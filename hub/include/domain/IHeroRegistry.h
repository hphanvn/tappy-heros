// =============================================================================
// Tappy Heroes — Domain Port: IHeroRegistry
// Abstract interface for querying and managing Hero Definitions
// =============================================================================
#pragma once

#include "domain/HeroDefinition.h"
#include <cstdint>
#include <cstddef>

namespace tappyheroes::domain {

class IHeroRegistry {
public:
    virtual ~IHeroRegistry() = default;

    /// Initializes registry and registers built-in/stored heroes
    virtual bool initialize() = 0;

    /// Lookup hero by unique ID (e.g. 101)
    virtual const HeroDefinition* getHeroById(uint16_t id) const = 0;

    /// Lookup hero by slug string (e.g. "dragon")
    virtual const HeroDefinition* getHeroBySlug(const char* slug) const = 0;

    /// Lookup hero by 0-indexed catalog position
    virtual const HeroDefinition* getHeroByIndex(size_t index) const = 0;

    /// Returns total number of registered heroes
    virtual size_t getHeroCount() const = 0;

    /// Returns the currently active hero definition
    virtual const HeroDefinition* getActiveHero() const = 0;

    /// Sets the currently active hero by ID
    virtual bool setActiveHero(uint16_t id) = 0;
};

} // namespace tappyheroes::domain

