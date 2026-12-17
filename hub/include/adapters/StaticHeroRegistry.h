// =============================================================================
// Tappy Heroes — Adapter: StaticHeroRegistry
// In-memory registry of available Hero companions implementing IHeroRegistry
// =============================================================================
#pragma once

#include "domain/IHeroRegistry.h"
#include <vector>
#include <cstring>

namespace tappyheroes::adapters {

class StaticHeroRegistry : public domain::IHeroRegistry {
public:
    StaticHeroRegistry();

    static StaticHeroRegistry& instance();

    bool initialize() override;

    const domain::HeroDefinition* getHeroById(uint16_t id) const override;
    const domain::HeroDefinition* getHeroBySlug(const char* slug) const override;
    const domain::HeroDefinition* getHeroByIndex(size_t index) const override;
    size_t getHeroCount() const override;

    const domain::HeroDefinition* getActiveHero() const override;
    bool setActiveHero(uint16_t id) override;

    /// Registers a new hero into the active catalog
    bool registerHero(const domain::HeroDefinition& hero);

private:
    std::vector<domain::HeroDefinition> m_heroes;
    uint16_t m_activeHeroId;
};

} // namespace tappyheroes::adapters

