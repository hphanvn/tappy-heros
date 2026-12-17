#!/usr/bin/env node
/**
 * Hub system-e2e suite runner (CI + local).
 *
 * Suites are plugins listed in scripts/system-e2e/suites.json and loaded from
 * app/e2e/system/suites/<id>.mjs.
 *
 * CLI:
 *   node run-suite.mjs <suiteId|all|--list>
 *
 * Env:
 *   SYSTEM_E2E_ART, SYSTEM_E2E_DISPLAY, SYSTEM_E2E_MQTT_WS, SYSTEM_E2E_PWA_URL
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ART, HUB_LOG, ROOT, createHarness } from './harness.mjs';

const SUITES_JSON = path.join(ROOT, 'scripts/system-e2e/suites.json');
const SYSTEM_DIR = path.dirname(fileURLToPath(import.meta.url));

function loadSuiteCatalog() {
  const raw = JSON.parse(fs.readFileSync(SUITES_JSON, 'utf8'));
  const suites = Array.isArray(raw.suites) ? raw.suites : [];
  return suites;
}

function availableIds(catalog) {
  return catalog.map((s) => s.id);
}

async function loadSuiteModule(entry) {
  const rel = entry.module || `./suites/${entry.id}.mjs`;
  const abs = path.resolve(SYSTEM_DIR, rel);
  const mod = await import(pathToFileURL(abs).href);
  if (typeof mod.default !== 'function') {
    throw new Error(`suite module ${rel} must export default async function(h)`);
  }
  return mod.default;
}

function writeReports(suiteArg, h, extra = {}) {
  const report = {
    when: new Date().toISOString(),
    suite: suiteArg,
    owner: h.OWNER,
    results: h.REPORT,
    ...extra,
  };
  fs.writeFileSync(path.join(ART, `report-${suiteArg}.json`), JSON.stringify(report, null, 2));
  const md = [
    `# System E2E — ${suiteArg}`,
    '',
    ...h.REPORT.map((r) => `- **${r.id}**: ${r.status} — ${r.detail.split('\n')[0]}`),
    '',
  ].join('\n');
  fs.writeFileSync(path.join(ART, `report-${suiteArg}.md`), md);
  return md;
}

async function main() {
  const arg = (process.argv[2] || process.env.SYSTEM_E2E_SUITE || 'all').trim();
  const catalog = loadSuiteCatalog();
  const ids = availableIds(catalog);

  if (arg === '--list') {
    for (const s of catalog) {
      console.log(`${s.id}\t${s.title || ''}`);
    }
    process.exit(0);
  }

  if (arg !== 'all' && !ids.includes(arg)) {
    console.error(`unknown suite "${arg}". Available: ${ids.join(', ')}, all`);
    process.exit(2);
  }

  fs.mkdirSync(ART, { recursive: true });
  const h = createHarness();
  h.log(`suite=${arg} art=${ART} display=${h.DISPLAY} owner=${h.OWNER}`);

  if (!fs.existsSync(HUB_LOG)) {
    throw new Error(`hub log missing: ${HUB_LOG} — start stack first (start-stack.sh)`);
  }

  const order = arg === 'all' ? catalog : catalog.filter((s) => s.id === arg);
  try {
    for (const entry of order) {
      h.suiteId = entry.id;
      h.log(`\n=== suite: ${entry.id} — ${entry.title || ''} ===`);
      const fn = await loadSuiteModule(entry);
      await fn(h);
    }

    const md = writeReports(arg, h);
    h.log('\n' + md);

    const failed = h.REPORT.filter((r) => r.status === 'FAIL').length;
    process.exit(failed ? 1 : 0);
  } catch (e) {
    console.error(e);
    writeReports(arg, h, { error: String(e) });
    process.exit(2);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(2);
});
