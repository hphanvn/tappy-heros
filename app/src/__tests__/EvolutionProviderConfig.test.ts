import { describe, it, expect } from 'vitest';
import {
  assertProductionSafeProviderConfig,
  loadDefaultEvolutionProviderConfig,
  resolveAlias,
  withClassProvider,
} from '../domain/evolution/providerConfig.js';

describe('Evolution provider config (EV-U-02 / EV-U-10 / EV-G-07)', () => {
  it('defaults to Muse Spark + Muse Image Standard tier', () => {
    const cfg = loadDefaultEvolutionProviderConfig();
    assertProductionSafeProviderConfig(cfg);
    expect(resolveAlias(cfg, 'evo-class-fast').model).toBe('muse-spark-1.3');
    expect(resolveAlias(cfg, 'evo-face-25d').model).toBe('muse-image-1.0');
    expect(resolveAlias(cfg, 'evo-face-25d').provider).toBe('meta-muse-image');
  });

  it('EV-U-02 swaps class provider via config only', () => {
    const cfg = loadDefaultEvolutionProviderConfig();
    const swapped = withClassProvider(cfg, 'anthropic', 'claude-sonnet-4-20250514');
    expect(resolveAlias(swapped, 'evo-class-fast').provider).toBe('anthropic');
    expect(resolveAlias(cfg, 'evo-class-fast').provider).toBe('meta');
  });

  it('EV-U-10 rejects Contributor tier models', () => {
    const cfg = loadDefaultEvolutionProviderConfig();
    const bad = structuredClone(cfg);
    (bad.aliases as Record<string, { provider: string; model: string }>)['evo-class-fast'] = {
      provider: 'meta',
      model: 'muse-spark-1.3-contributor',
    };
    expect(() => assertProductionSafeProviderConfig(bad)).toThrow(/Contributor/);
  });
});
