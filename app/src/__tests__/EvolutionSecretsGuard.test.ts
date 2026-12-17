import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/** EV-G-06 — PWA source must not embed Meta/OpenAI secret material. */
describe('Evolution secrets guard', () => {
  it('default provider config references env var name only', () => {
    const cfg = JSON.parse(
      fs.readFileSync(path.join(root, 'src/config/evolution.providers.default.json'), 'utf8')
    );
    expect(cfg.meta.apiKeyEnv).toBe('META_MODEL_API_KEY');
    const raw = JSON.stringify(cfg);
    expect(raw).not.toMatch(/sk-[a-zA-Z0-9]{10,}/);
    expect(raw).not.toMatch(/META_MODEL_API_KEY\s*=\s*['\"][^'\"]+/);
  });

  it('no hardcoded Muse API keys in evolution domain/adapters', () => {
    const dirs = [
      path.join(root, 'src/domain/evolution'),
      path.join(root, 'src/adapters/ai'),
    ];
    const offenders: string[] = [];
    for (const dir of dirs) {
      for (const file of walk(dir)) {
        if (!/\.(ts|tsx|json)$/.test(file)) continue;
        const text = fs.readFileSync(file, 'utf8');
        if (/api[_-]?key\s*[:=]\s*['\"][a-zA-Z0-9_-]{20,}/i.test(text)) {
          offenders.push(file);
        }
      }
    }
    expect(offenders).toEqual([]);
  });
});

function walk(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const out: string[] = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walk(p));
    else out.push(p);
  }
  return out;
}
