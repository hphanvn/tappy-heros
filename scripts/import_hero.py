"""
Tappy Heroes — Automated Contractor Hero Importer & Catalog Generator
Usage:
    python scripts/import_hero.py <path_to_hero_dir>
    python scripts/import_hero.py --all
    python scripts/import_hero.py --validate-only <path_to_hero_dir>
"""

import os
import sys
import json
import argparse
from PIL import Image

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.dirname(SCRIPT_DIR)
CHARACTERS_DIR = os.path.join(PROJECT_ROOT, "media", "characters")
SRC_DIR = os.path.join(PROJECT_ROOT, "hub", "src", "app")
INCLUDE_DIR = os.path.join(PROJECT_ROOT, "hub", "include")

def validate_hero_manifest(hero_dir):
    manifest_path = os.path.join(hero_dir, "hero.json")
    if not os.path.exists(manifest_path):
        raise FileNotFoundError(f"Missing hero.json in {hero_dir}")
    
    with open(manifest_path, "r", encoding="utf-8") as f:
        data = json.load(f)
    
    required_fields = ["id", "slug", "name", "defaultTitle", "themeColorHex", "standbyImage"]
    for field in required_fields:
        if field not in data:
            raise ValueError(f"Manifest {manifest_path} missing required field: '{field}'")
    
    standby_path = os.path.join(hero_dir, data["standbyImage"])
    if not os.path.exists(standby_path):
        raise FileNotFoundError(f"Missing standby image: {standby_path}")
    
    # Legacy hero.json "animation" / fire celebration frames are ignored —
    # quest-complete is AI Evolution Geared + WAV (see ai-hero-evolution-architecture.md).
    if "animation" in data:
        print("[WARN] hero.json animation block is retired; ignoring celebration frames")

    print(f"[OK] Manifest validated: ID {data['id']} ({data['name']}) in {hero_dir}")
    return data

def image_to_lvgl_c(im, var_name, out_c_path):
    w, h = im.size
    print(f"  Generating {var_name} ({w}x{h}) -> {out_c_path}")
    
    with open(out_c_path, "w", encoding="utf-8") as f:
        f.write('#include <lvgl.h>\n\n')
        f.write("#if LV_COLOR_DEPTH == 16 && LV_COLOR_16_SWAP == 0\n\n")
        f.write(f"const LV_ATTRIBUTE_MEM_ALIGN LV_ATTRIBUTE_LARGE_CONST uint8_t {var_name}_map[] = {{\n")
        
        pixels = list(im.getdata())
        line_bytes = []
        for r, g, b, a in pixels:
            rgb565 = ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3)
            b0 = rgb565 & 0xFF
            b1 = (rgb565 >> 8) & 0xFF
            b2 = a
            line_bytes.append(f"0x{b0:02x},0x{b1:02x},0x{b2:02x}")
            
            if len(line_bytes) >= 8:
                f.write("  " + ",".join(line_bytes) + ",\n")
                line_bytes = []
        if line_bytes:
            f.write("  " + ",".join(line_bytes) + ",\n")
            
        f.write("};\n\n")
        f.write(f"const lv_img_dsc_t {var_name} = {{\n")
        f.write("  .header = {\n")
        f.write("    .cf = LV_IMG_CF_TRUE_COLOR_ALPHA,\n")
        f.write("    .always_zero = 0,\n")
        f.write("    .reserved = 0,\n")
        f.write(f"    .w = {w},\n")
        f.write(f"    .h = {h},\n")
        f.write("  },\n")
        f.write(f"  .data_size = {w * h} * LV_IMG_PX_SIZE_ALPHA_BYTE,\n")
        f.write(f"  .data = {var_name}_map,\n")
        f.write("};\n\n")
        f.write("#endif\n")

def generate_hero_catalog_cpp(heroes_data):
    """
    Generates hub/src/app/HeroCatalog.cpp for the stock dragon buddy only.
    Unicorn / Kitsune / stage morph packs are retired.
    """
    catalog_path = os.path.join(SRC_DIR, "HeroCatalog.cpp")
    print(f"Generating dynamic catalog: {catalog_path}")

    # Prefer dragon; ignore retired creature-picker packs if still on disk.
    dragon = next((h for h in heroes_data if h.get("slug") == "dragon"), None)
    if not dragon:
        raise ValueError("Stock buddy requires media/characters/dragon/hero.json")
    heroes_data = [dragon]

    with open(catalog_path, "w", encoding="utf-8") as f:
        f.write("// =============================================================================\n")
        f.write("// Tappy Heroes — Catalog: Static Hero Registry Implementation (Auto-generated)\n")
        f.write("// Stock nest buddy only — Muse Evolution owns quest looks.\n")
        f.write("// =============================================================================\n\n")
        f.write('#include "adapters/StaticHeroRegistry.h"\n')
        f.write('#include "assets/dragon_assets.h"\n')
        f.write('#include <Arduino.h>\n\n')
        f.write("namespace tappyheroes::adapters {\n\n")

        default_id = heroes_data[0]["id"] if heroes_data else 101

        f.write("StaticHeroRegistry::StaticHeroRegistry()\n")
        f.write(f"    : m_activeHeroId({default_id})\n")
        f.write("{\n}\n\n")

        f.write("StaticHeroRegistry& StaticHeroRegistry::instance() {\n")
        f.write("    static StaticHeroRegistry s_instance;\n")
        f.write("    return s_instance;\n")
        f.write("}\n\n")

        f.write("bool StaticHeroRegistry::initialize() {\n")
        f.write("    m_heroes.clear();\n\n")

        for hero in heroes_data:
            hid = hero["id"]
            slug = hero["slug"]
            name = hero["name"]
            title = hero["defaultTitle"]
            theme = hero.get("themeColorHex", "0xF59E0B")
            glow = hero.get("badgeGlowHex", "0x10B981")

            f.write(f"    // Hero {hid}: {name}\n")
            f.write("    {\n")
            f.write("        domain::HeroDefinition def{};\n")
            f.write(f"        def.id = {hid};\n")
            f.write(f'        def.slug = "{slug}";\n')
            f.write(f'        def.name = "{name}";\n')
            f.write(f'        def.defaultTitle = "{title}";\n')
            f.write(f"        def.themeColorHex = {theme};\n")
            f.write(f"        def.badgeGlowHex  = {glow};\n")
            f.write("        def.standbyImg    = &img_hero_dragon_stage1;\n")
            f.write("        for (uint8_t s = 0; s < 5; ++s) {\n")
            f.write("            def.stageStandbyImgs[s] = &img_hero_dragon_stage1;\n")
            f.write("        }\n")
            f.write("        def.avatarImg     = nullptr;\n")
            f.write("        m_heroes.push_back(def);\n")
            f.write("    }\n\n")

        f.write(f"    m_activeHeroId = {default_id};\n")
        f.write('    TH_LOGF("[HeroCatalog] Initialized stock buddy: %s (ID %u)\\n",\n')
        f.write("                  m_heroes.empty() ? \"?\" : m_heroes[0].name, m_activeHeroId);\n")
        f.write("    return true;\n")
        f.write("}\n\n")
        
        # Accessors implementation
        f.write("""const domain::HeroDefinition* StaticHeroRegistry::getHeroById(uint16_t id) const {
    for (const auto& hero : m_heroes) {
        if (hero.id == id) return &hero;
    }
    return nullptr;
}

const domain::HeroDefinition* StaticHeroRegistry::getHeroBySlug(const char* slug) const {
    if (!slug) return nullptr;
    if (strcmp(slug, "unicorn") == 0 || strcmp(slug, "kitsune") == 0 ||
        strcmp(slug, "phoenix") == 0 || strcmp(slug, "griffin") == 0) {
        slug = "dragon";
    }
    for (const auto& hero : m_heroes) {
        if (strcmp(hero.slug, slug) == 0) return &hero;
    }
    return nullptr;
}

const domain::HeroDefinition* StaticHeroRegistry::getHeroByIndex(size_t index) const {
    if (index < m_heroes.size()) return &m_heroes[index];
    return nullptr;
}

size_t StaticHeroRegistry::getHeroCount() const {
    return m_heroes.size();
}

const domain::HeroDefinition* StaticHeroRegistry::getActiveHero() const {
    const auto* hero = getHeroById(m_activeHeroId);
    if (!hero && !m_heroes.empty()) return &m_heroes[0];
    return hero;
}

bool StaticHeroRegistry::setActiveHero(uint16_t id) {
    if (getHeroById(id) != nullptr) {
        m_activeHeroId = id;
        Serial.printf("[HeroCatalog] Active hero switched to ID: %u\\n", id);
        return true;
    }
    Serial.printf("[HeroCatalog] ERROR: Cannot switch to unknown hero ID: %u\\n", id);
    return false;
}

bool StaticHeroRegistry::registerHero(const domain::HeroDefinition& hero) {
    for (auto& existing : m_heroes) {
        if (existing.id == hero.id) {
            existing = hero;
            Serial.printf("[HeroCatalog] Updated hero ID %u: %s\\n", hero.id, hero.name);
            return true;
        }
    }
    m_heroes.push_back(hero);
    Serial.printf("[HeroCatalog] Registered new hero ID %u: %s\\n", hero.id, hero.name);
    return true;
}

} // namespace tappyheroes::adapters
""")

def main():
    parser = argparse.ArgumentParser(description="Tappy Heroes Contractor Hero Importer")
    parser.add_argument("hero_dir", nargs="?", default=None, help="Path to hero folder (e.g. media/characters/dragon)")
    parser.add_argument("--all", action="store_true", help="Scan and import all heroes in media/characters")
    parser.add_argument("--validate-only", action="store_true", help="Validate manifest and assets without generating code")
    
    args = parser.parse_args()
    
    target_dirs = []
    if args.all or not args.hero_dir:
        if os.path.exists(CHARACTERS_DIR):
            for d in os.listdir(CHARACTERS_DIR):
                sub = os.path.join(CHARACTERS_DIR, d)
                if os.path.isdir(sub) and os.path.exists(os.path.join(sub, "hero.json")):
                    target_dirs.append(sub)
    elif args.hero_dir:
        target_dirs.append(os.path.abspath(args.hero_dir))
    
    if not target_dirs:
        print("No hero directories with hero.json found!")
        sys.exit(1)
        
    heroes_data = []
    for d in target_dirs:
        data = validate_hero_manifest(d)
        heroes_data.append(data)
        
    if args.validate_only:
        print(f"\nAll {len(heroes_data)} hero manifests successfully validated.")
        sys.exit(0)
        
    # Generate catalog
    generate_hero_catalog_cpp(heroes_data)
    print("\nHero Catalog successfully updated!")

if __name__ == "__main__":
    main()

