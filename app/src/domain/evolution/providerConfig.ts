/**
 * Evolution provider alias config — validates Meta Standard tier (no contributor).
 */

import defaultConfig from '../../config/evolution.providers.default.json';
import type { EvoImageAlias } from './types.js';

export type EvolutionProviderConfig = typeof defaultConfig;

const CONTRIBUTOR = /contributor/i;

export function loadDefaultEvolutionProviderConfig(): EvolutionProviderConfig {
  return structuredClone(defaultConfig);
}

/**
 * Prod kill-switch: force Class Kit (no Muse / no face) without firmware flash.
 * Set `VITE_EVOLUTION_KIT_ONLY=1` (or true/yes) in the PWA env.
 *
 * Default (arch §0.6): `evo-face-25d` → Muse Image. Missing face / Muse down
 * falls through ImageGenRouter → Class Kit; kill-switch skips Muse entirely.
 */
export function resolveDefaultImageAlias(
  env: Record<string, string | undefined> = (
    typeof import.meta !== 'undefined'
      ? (import.meta as ImportMeta & { env?: Record<string, string | undefined> }).env
      : undefined
  ) ?? {}
): EvoImageAlias {
  const raw = String(env.VITE_EVOLUTION_KIT_ONLY ?? env.EVOLUTION_KIT_ONLY ?? '')
    .trim()
    .toLowerCase();
  if (raw === '1' || raw === 'true' || raw === 'yes' || raw === 'on') {
    return 'evo-kit-only';
  }
  return 'evo-face-25d';
}

/** EV-U-10 / EV-G-07 — fail closed if Contributor tier sneaks into prod config. */
export function assertProductionSafeProviderConfig(cfg: EvolutionProviderConfig): void {
  for (const [alias, binding] of Object.entries(cfg.aliases)) {
    const model = String((binding as { model?: string }).model ?? '');
    if (CONTRIBUTOR.test(model) || CONTRIBUTOR.test(alias)) {
      throw new Error(`Contributor-tier model forbidden in prod: ${alias}=${model}`);
    }
  }
}

export function resolveAlias(
  cfg: EvolutionProviderConfig,
  alias: keyof EvolutionProviderConfig['aliases']
): { provider: string; model: string } {
  const row = cfg.aliases[alias] as { provider: string; model: string };
  if (!row) throw new Error(`unknown alias ${String(alias)}`);
  return { provider: row.provider, model: row.model };
}

/** EV-U-02 — swap class alias provider without domain code changes. */
export function withClassProvider(
  cfg: EvolutionProviderConfig,
  provider: string,
  model: string
): EvolutionProviderConfig {
  const next = structuredClone(cfg);
  (next.aliases as Record<string, { provider: string; model: string }>)['evo-class-fast'] = {
    provider,
    model,
  };
  assertProductionSafeProviderConfig(next);
  return next;
}
