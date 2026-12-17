#!/usr/bin/env node
/**
 * scripts/agent/check-invariants.mjs
 *
 * Fast Zero-Regression & Anti-Erosion Pre-flight Gate.
 * Execution time: < 100ms.
 * Runs on: Windows, macOS, Linux, CI (Node >= 18).
 *
 * Checks:
 *  1. Anti-Test-Erosion: Detects deleted or weakened test assertions in git diff.
 *  2. Frozen Core Boundary: Detects unapproved mutations to core domain/HAL interfaces.
 *  3. Anti-Silent-Stub (G6): Detects no-op / fake-ACK stubs on critical paths.
 *  4. Fast Suite Routing: Suggests the minimum targeted probe set to optimize dev time.
 */

import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');

// --- Configuration ---
const FROZEN_CORE_PATTERNS = [
  /^hub\/include\/domain\//,
  /^hub\/include\/hal\//,
];

const TEST_FILE_PATTERNS = [
  /(?:^|[/\\])(?:test|tests|__tests__|e2e)[/\\]/,
  /\.(?:test|spec)\.[a-zA-Z0-9]+$/,
  /^hub\/test\//,
];

const ASSERTION_REGEX = /^\s*[-+]\s*(assert(?:_[a-zA-Z0-9]+)?|ASSERT_[A-Z0-9_]+|EXPECT_[A-Z0-9_]+|expect\s*\(|it\s*\(|test\s*\(|describe\s*\(|suite\s*\()/;
const COMMENTED_OUT_REGEX = /^\s*[+]\s*(?:\/\/|\/\*)/;
const STUB_SUSPECT_REGEX = /^\s*[+]\s*(?:return\s+true\s*;\s*\/\/\s*stub|TODO\s*:\s*stub|\/\*\s*stub\s*\*\/|pass\s*#\s*stub)/i;

// Parse CLI flags
const args = process.argv.slice(2);
let baseRef = '';
let stagedOnly = false;
let jsonOutput = false;

for (let i = 0; i < args.length; i++) {
  if (args[i] === '--staged') stagedOnly = true;
  else if (args[i] === '--json') jsonOutput = true;
  else if (args[i] === '--base' && args[i + 1]) {
    baseRef = args[++i];
  } else if (args[i] === '--help' || args[i] === '-h') {
    console.log(`Usage: node scripts/agent/check-invariants.mjs [options]
Options:
  --staged        Check staged changes only
  --base <ref>    Compare diff against git ref (e.g. origin/master or HEAD~1)
  --json          Output structured JSON
  --help, -h      Show this help message`);
    process.exit(0);
  }
}

function runGit(cmd) {
  try {
    return execSync(cmd, { cwd: ROOT, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
  } catch (err) {
    return '';
  }
}

function getChangedFiles(base) {
  if (stagedOnly) {
    const out = runGit('git diff --cached --name-only --diff-filter=ACMRD');
    return out ? out.split('\n').filter(Boolean) : [];
  }
  if (base) {
    const out = runGit(`git diff --name-only --diff-filter=ACMRD ${base}`);
    return out ? out.split('\n').filter(Boolean) : [];
  }
  // Default: check both staged & unstaged vs HEAD
  const out = runGit('git diff HEAD --name-only --diff-filter=ACMRD');
  if (out) return out.split('\n').filter(Boolean);
  // Fallback if no commits yet or detached
  const untracked = runGit('git status --porcelain');
  return untracked ? untracked.split('\n').map(l => l.substring(3).trim()).filter(Boolean) : [];
}

function getDiff(base) {
  if (stagedOnly) {
    return runGit('git diff --cached -U3');
  }
  if (base) {
    return runGit(`git diff -U3 ${base}`);
  }
  return runGit('git diff HEAD -U3');
}

function isTestFile(filepath) {
  const norm = filepath.replace(/\\/g, '/');
  return TEST_FILE_PATTERNS.some(p => p.test(norm));
}

function isFrozenCore(filepath) {
  const norm = filepath.replace(/\\/g, '/');
  return FROZEN_CORE_PATTERNS.some(p => p.test(norm));
}

function checkDiffForViolations(diffText) {
  const violations = [];
  const warnings = [];
  const fileDiffs = diffText.split(/^diff --git /m);

  for (const block of fileDiffs) {
    if (!block.trim()) continue;
    const headerMatch = block.match(/^a\/(\S+)\s+b\/(\S+)/);
    if (!headerMatch) continue;
    const filename = headerMatch[2] === '/dev/null' ? headerMatch[1] : headerMatch[2];
    const isTest = isTestFile(filename);

    const lines = block.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];

      // Anti-test erosion check
      if (isTest && line.startsWith('-') && !line.startsWith('---')) {
        if (ASSERTION_REGEX.test(line)) {
          // Check if it was merely modified or replaced on the next line
          const nextLine = lines[i + 1] || '';
          const isReplacement = nextLine.startsWith('+') && ASSERTION_REGEX.test(nextLine) && !COMMENTED_OUT_REGEX.test(nextLine);
          if (!isReplacement) {
            violations.push({
              type: 'TEST_EROSION',
              file: filename,
              line: line.substring(1).trim(),
              message: `Deleted test assertion without equivalent replacement: "${line.substring(1).trim()}"`,
            });
          }
        }
      }

      // Anti-silent stub check (G6)
      if (line.startsWith('+') && !line.startsWith('+++')) {
        if (STUB_SUSPECT_REGEX.test(line)) {
          warnings.push({
            type: 'SILENT_STUB_WARNING',
            file: filename,
            line: line.substring(1).trim(),
            message: `Suspect stub pattern detected on critical path: "${line.substring(1).trim()}"`,
          });
        }
      }
    }
  }

  return { violations, warnings };
}

function mapSuitesForFiles(files) {
  const suiteMapPath = path.join(ROOT, 'scripts/agent/suite-map.json');
  if (!fs.existsSync(suiteMapPath)) return { suites: [], unitHints: [] };

  try {
    const raw = fs.readFileSync(suiteMapPath, 'utf8');
    const data = JSON.parse(raw);
    const matched = new Set();
    const unitHints = new Set();

    let touchedHub = false;
    let touchedApp = false;
    let touchedWorkers = false;

    for (const file of files) {
      const norm = file.replace(/\\/g, '/');
      if (norm.startsWith('hub/') || norm.startsWith('sim/')) touchedHub = true;
      if (norm.startsWith('app/')) touchedApp = true;
      if (norm.startsWith('workers/')) touchedWorkers = true;

      for (const rule of data.rules || []) {
        for (const glob of rule.globs || []) {
          // Simple regex-based glob matcher
          const regexStr = '^' + glob
            .replace(/\*\*/g, '.*')
            .replace(/\*/g, '[^/]*')
            .replace(/\?/g, '.') + '$';
          if (new RegExp(regexStr).test(norm)) {
            for (const s of rule.suites || []) matched.add(s);
          }
        }
      }
    }

    if (touchedHub && matched.size === 0) {
      for (const s of data.default_hub_suites || ['nfc-lifecycle']) matched.add(s);
    }

    if (touchedHub) unitHints.add('pio test -e native');
    if (touchedApp) unitHints.add('cd app && npm test');
    if (touchedWorkers) unitHints.add('cd workers/gemini-gateway && npm test (if configured)');

    return {
      suites: Array.from(matched),
      unitHints: Array.from(unitHints),
      touchedHub,
      touchedApp,
      touchedWorkers,
    };
  } catch (err) {
    return { suites: ['nfc-lifecycle'], unitHints: [] };
  }
}

// --- Main Execution ---
const startTime = performance.now();
const changedFiles = getChangedFiles(baseRef);
const diffText = getDiff(baseRef);

const { violations, warnings } = checkDiffForViolations(diffText);
const frozenCoreTouched = changedFiles.filter(isFrozenCore);
if (frozenCoreTouched.length > 0) {
  warnings.push({
    type: 'FROZEN_CORE_TOUCHED',
    files: frozenCoreTouched,
    message: `Core architectural domain/HAL interfaces touched: ${frozenCoreTouched.join(', ')}. Ensure backward compatibility.`,
  });
}

const { suites, unitHints, touchedHub, touchedApp } = mapSuitesForFiles(changedFiles);
const elapsedMs = Math.round(performance.now() - startTime);

const result = {
  ok: violations.length === 0,
  elapsedMs,
  changedFilesCount: changedFiles.length,
  violations,
  warnings,
  plan: {
    recommendedUnitCommands: unitHints,
    requiredSystemSuites: suites,
    shortcutCommand: suites.length > 0
      ? `scripts/agent/probe-suite.sh ${suites.join(' ')}`
      : 'None (no glass/MQTT paths touched)',
  },
};

if (jsonOutput) {
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.ok ? 0 : 1);
}

// Visual CLI Output
console.log('\n======================================================');
console.log('  \x1b[1mHero-Forge Fast Invariant Pre-Flight Gate\x1b[0m');
console.log(`  Checked in ${elapsedMs}ms | Changed files: ${changedFiles.length}`);
console.log('======================================================\n');

if (changedFiles.length === 0) {
  console.log('\x1b[32m✔ Working tree is clean. No invariant violations detected.\x1b[0m\n');
  process.exit(0);
}

// Report Violations (Hard stops)
if (violations.length > 0) {
  console.log('\x1b[31;1m✖ CRITICAL INVARIANT VIOLATION(S) DETECTED (G7 HARD STOP):\x1b[0m');
  for (const v of violations) {
    console.log(`  \x1b[31m[${v.type}]\x1b[0m ${v.file}`);
    console.log(`    ↳ ${v.message}`);
  }
  console.log('\n\x1b[33;1mRULE:\x1b[0m Never delete or weaken existing test assertions to make a fix pass.');
  console.log('      Fix your implementation to satisfy the contract instead.\n');
}

// Report Warnings
if (warnings.length > 0) {
  console.log('\x1b[33;1m⚠ WARNINGS / SEAM AUDIT:\x1b[0m');
  for (const w of warnings) {
    console.log(`  \x1b[33m[${w.type}]\x1b[0m ${w.message}`);
  }
  console.log('');
}

// Fast Dev Plan (Optimizing Development Time)
console.log('\x1b[36;1m⚡ OPTIMIZED FAST-VERIFICATION PLAN (Save Dev Time):\x1b[0m');
if (unitHints.length > 0) {
  console.log('  \x1b[1mTier 1 (Fast Unit):\x1b[0m');
  for (const u of unitHints) {
    console.log(`    $ ${u}`);
  }
} else {
  console.log('  \x1b[1mTier 1 (Fast Unit):\x1b[0m None required');
}

if (suites.length > 0) {
  console.log('  \x1b[1mTier 2 (Targeted E2E - Do NOT run full catalog):\x1b[0m');
  console.log(`    $ scripts/agent/probe-suite.sh ${suites.join(' ')}`);
} else {
  console.log('  \x1b[1mTier 2 (Targeted E2E):\x1b[0m None required for this change surface.');
}
console.log('======================================================\n');

if (!result.ok) {
  process.exit(1);
}
