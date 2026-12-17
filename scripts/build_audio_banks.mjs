import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const ROOT = path.resolve('.');
const SAMPLE_RATE = 16000;

const CHEERS = [
  ['good_job', 'Good job!'],
  ['well_done', 'Well done!'],
  ['you_did_it', 'You did it!'],
  ['awesome', 'Awesome!'],
  ['nice_work', 'Nice work!'],
  ['way_to_go', 'Way to go!'],
  ['high_five', 'High five!'],
  ['super_star', 'Super star!'],
];

const ENCOURAGES = [
  ['no_worries_next_time', 'No worries, try again next time!'],
  ['thats_okay_next_time', "That's okay, you'll get it next time!"],
  ['nice_try_soon', 'Nice try! Try again soon!'],
  ['youve_got_this', "You've got this next time!"],
  ['keep_going_next', 'Keep going, try again next time!'],
  ['dont_worry_try_again', "Don't worry, try again next time!"],
];

function processWav(filePath) {
  const buf = fs.readFileSync(filePath);
  if (buf.subarray(0, 4).toString() !== 'RIFF' || buf.subarray(8, 12).toString() !== 'WAVE') {
    throw new Error(`Invalid WAV file: ${filePath}`);
  }

  // Find 'fmt ' and 'data' chunks
  let offset = 12;
  let fmtFound = false;
  let dataOffset = -1;
  let dataLength = -1;

  while (offset < buf.length) {
    const chunkId = buf.subarray(offset, offset + 4).toString();
    const chunkSize = buf.readUInt32LE(offset + 4);
    if (chunkId === 'fmt ') {
      fmtFound = true;
      const audioFormat = buf.readUInt16LE(offset + 8);
      const numChannels = buf.readUInt16LE(offset + 10);
      const sampleRate = buf.readUInt32LE(offset + 12);
      const bitsPerSample = buf.readUInt16LE(offset + 22);
      if (audioFormat !== 1 || numChannels !== 1 || sampleRate !== 16000 || bitsPerSample !== 16) {
        throw new Error(`Unexpected audio format in ${filePath}: format=${audioFormat}, ch=${numChannels}, rate=${sampleRate}, bits=${bitsPerSample}`);
      }
    } else if (chunkId === 'data') {
      dataOffset = offset + 8;
      dataLength = chunkSize;
      break;
    }
    offset += 8 + chunkSize;
  }

  if (!fmtFound || dataOffset === -1) {
    throw new Error(`Missing fmt or data chunk in ${filePath}`);
  }

  const rawBytes = buf.subarray(dataOffset, dataOffset + dataLength);
  const numSamples = Math.floor(rawBytes.length / 2);
  const samples = new Int16Array(numSamples);
  for (let i = 0; i < numSamples; i++) {
    samples[i] = rawBytes.readInt16LE(i * 2);
  }

  // Silence trimming with 350 threshold
  let firstAudible = -1;
  let lastAudible = -1;
  for (let i = 0; i < numSamples; i++) {
    if (Math.abs(samples[i]) > 350) {
      if (firstAudible === -1) firstAudible = i;
      lastAudible = i;
    }
  }

  if (firstAudible === -1) {
    firstAudible = 0;
    lastAudible = numSamples - 1;
  }

  // Pad 40ms lead-in (640 samples) and 80ms lead-out (1280 samples)
  const startIdx = Math.max(0, firstAudible - 640);
  const endIdx = Math.min(numSamples - 1, lastAudible + 1280);
  const trimmed = samples.slice(startIdx, endIdx + 1);

  // Fade in (160 samples = 10ms) & Fade out (320 samples = 20ms)
  const fadeIn = Math.min(160, Math.floor(trimmed.length / 4));
  for (let i = 0; i < fadeIn; i++) {
    trimmed[i] = Math.round(trimmed[i] * (i / fadeIn));
  }
  const fadeOut = Math.min(320, Math.floor(trimmed.length / 4));
  for (let i = 0; i < fadeOut; i++) {
    const idx = trimmed.length - 1 - i;
    trimmed[idx] = Math.round(trimmed[idx] * (i / fadeOut));
  }

  // Peak normalization to 26000
  let peak = 0;
  for (let i = 0; i < trimmed.length; i++) {
    const abs = Math.abs(trimmed[i]);
    if (abs > peak) peak = abs;
  }
  const scale = peak > 0 ? 26000 / peak : 1;
  for (let i = 0; i < trimmed.length; i++) {
    trimmed[i] = Math.max(-32768, Math.min(32767, Math.round(trimmed[i] * scale)));
  }

  // Generate 44-byte canonical WAV
  const pcmByteLength = trimmed.length * 2;
  const wavBuf = Buffer.alloc(44 + pcmByteLength);
  wavBuf.write('RIFF', 0);
  wavBuf.writeUInt32LE(36 + pcmByteLength, 4);
  wavBuf.write('WAVE', 8);
  wavBuf.write('fmt ', 12);
  wavBuf.writeUInt32LE(16, 16);
  wavBuf.writeUInt16LE(1, 20); // PCM
  wavBuf.writeUInt16LE(1, 22); // Mono
  wavBuf.writeUInt32LE(16000, 24); // Sample rate
  wavBuf.writeUInt32LE(32000, 28); // Byte rate (16000 * 2)
  wavBuf.writeUInt16LE(2, 32); // Block align (1 * 2)
  wavBuf.writeUInt16LE(16, 34); // Bits per sample
  wavBuf.write('data', 36);
  wavBuf.writeUInt32LE(pcmByteLength, 40);

  for (let i = 0; i < trimmed.length; i++) {
    wavBuf.writeInt16LE(trimmed[i], 44 + i * 2);
  }

  return { samples: trimmed, wavBuf };
}

function writeHubBank(items, name, headerPath, sourcePath) {
  const decls = [];
  const bodies = [];
  for (const item of items) {
    const varName = `${name}_${item.slug}_pcm`;
    decls.push(`extern const int16_t ${varName}[];`);
    decls.push(`extern const size_t ${varName}_len;`);

    const hexLines = [];
    let line = [];
    for (let i = 0; i < item.samples.length; i++) {
      line.push(item.samples[i].toString());
      if (line.length >= 12) {
        hexLines.push('  ' + line.join(', ') + ',');
        line = [];
      }
    }
    if (line.length > 0) {
      hexLines.push('  ' + line.join(', ') + ',');
    }

    bodies.push(
      `const int16_t ${varName}[] = {\n` +
      hexLines.join('\n') +
      `\n};\nconst size_t ${varName}_len = sizeof(${varName}) / sizeof(${varName}[0]);\n`
    );
  }

  const TypeName = name.charAt(0).toUpperCase() + name.slice(1) + 'Sound';
  const tableEntries = items
    .map((item) => `  { ${name}_${item.slug}_pcm, sizeof(${name}_${item.slug}_pcm) / sizeof(${name}_${item.slug}_pcm[0]), "${item.phrase}" }`)
    .join(',\n');

  const headerContent = `// =============================================================================
// Tappy Heroes — Stock ${name === 'cheer' ? 'quest-complete cheer' : 'quest-timeout encourage'} phrases (16 kHz mono PCM)
// Natural human voice synthesis — do not edit by hand.
// =============================================================================
#pragma once

#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef struct {
    const int16_t* pcm;
    size_t sampleCount;
    const char* phrase;
} ${TypeName};

#define k${name.charAt(0).toUpperCase() + name.slice(1)}SoundCount ${items.length}
#define k${name.charAt(0).toUpperCase() + name.slice(1)}SampleRate ${SAMPLE_RATE}

${decls.join('\n')}

extern const ${TypeName} k${name.charAt(0).toUpperCase() + name.slice(1)}Sounds[k${name.charAt(0).toUpperCase() + name.slice(1)}SoundCount];

#ifdef __cplusplus
}
#endif
`;

  const sourceContent = `#include "assets/${name}_sounds.h"\n\n` +
    bodies.join('\n') +
    `\nconst ${TypeName} k${name.charAt(0).toUpperCase() + name.slice(1)}Sounds[k${name.charAt(0).toUpperCase() + name.slice(1)}SoundCount] = {\n${tableEntries}\n};\n`;

  fs.writeFileSync(headerPath, headerContent, 'utf-8');
  fs.writeFileSync(sourcePath, sourceContent, 'utf-8');
  console.log(`Wrote ${headerPath}`);
  console.log(`Wrote ${sourcePath} (${Math.round(fs.statSync(sourcePath).size / 1024)} KiB)`);
}

function writeAppBank(items, name, tsPath) {
  const TypeName = name.charAt(0).toUpperCase() + name.slice(1);
  const constName = `STOCK_${name.toUpperCase()}_CLIPS`;
  const entries = [];

  for (const item of items) {
    const b64 = item.wavBuf.toString('base64');
    const digest = crypto.createHash('sha256').update(item.wavBuf).digest('hex').slice(0, 12);
    entries.push(
      `  {\n` +
      `    id: '${item.slug}',\n` +
      `    phrase: ${JSON.stringify(item.phrase)},\n` +
      `    sha12: '${digest}',\n` +
      `    wavBase64: '${b64}',\n` +
      `  }`
    );
  }

  const tsContent = `/**
 * Stock ${name === 'cheer' ? 'quest-complete cheer' : 'quest-timeout encourage'} WAVs (16 kHz mono PCM).
 * Natural human voice synthesis — do not edit by hand.
 */

export interface Stock${TypeName}Clip {
  id: string;
  phrase: string;
  sha12: string;
  wavBase64: string;
}

export const ${constName}: readonly Stock${TypeName}Clip[] = [
${entries.join(',\n')},
] as const;

export function decodeStock${TypeName}Wav(clip: Stock${TypeName}Clip): Uint8Array {
  const bin = atob(clip.wavBase64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Stable pick from idempotency key (same quest → same ${name}). */
export function pickStock${TypeName}(seed: string): Stock${TypeName}Clip {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const idx = Math.abs(h) % ${constName}.length;
  return ${constName}[idx]!;
}
`;

  fs.writeFileSync(tsPath, tsContent, 'utf-8');
  console.log(`Wrote ${tsPath} (${Math.round(fs.statSync(tsPath).size / 1024)} KiB)`);
}

// Ensure directories exist
const dirs = [
  'media/sounds/cheers',
  'media/sounds/encourages',
  'app/src/adapters/ai/tts/stockCheers',
  'app/src/adapters/ai/tts/stockEncourages',
];
for (const dir of dirs) {
  fs.mkdirSync(dir, { recursive: true });
}

// Process Cheers
const processedCheers = [];
for (const [slug, phrase] of CHEERS) {
  const src = `.tmp/synthesized/cheer_${slug}.wav`;
  const { samples, wavBuf } = processWav(src);
  processedCheers.push({ slug, phrase, samples, wavBuf });

  fs.writeFileSync(`media/sounds/cheers/${slug}.wav`, wavBuf);
  fs.writeFileSync(`app/src/adapters/ai/tts/stockCheers/${slug}.wav`, wavBuf);
  console.log(`Processed cheer '${slug}': ${samples.length} samples (${(samples.length / 16000).toFixed(2)}s)`);
}

// Process Encourages
const processedEncourages = [];
for (const [slug, phrase] of ENCOURAGES) {
  const src = `.tmp/synthesized/encourage_${slug}.wav`;
  const { samples, wavBuf } = processWav(src);
  processedEncourages.push({ slug, phrase, samples, wavBuf });

  fs.writeFileSync(`media/sounds/encourages/${slug}.wav`, wavBuf);
  fs.writeFileSync(`app/src/adapters/ai/tts/stockEncourages/${slug}.wav`, wavBuf);
  console.log(`Processed encourage '${slug}': ${samples.length} samples (${(samples.length / 16000).toFixed(2)}s)`);
}

// Write Hub and App Banks
writeHubBank(processedCheers, 'cheer', 'hub/include/assets/cheer_sounds.h', 'hub/src/assets/cheer_bank.c');
writeHubBank(processedEncourages, 'encourage', 'hub/include/assets/encourage_sounds.h', 'hub/src/assets/encourage_bank.c');

writeAppBank(processedCheers, 'cheer', 'app/src/adapters/ai/tts/stockCheerBank.ts');
writeAppBank(processedEncourages, 'encourage', 'app/src/adapters/ai/tts/stockEncourageBank.ts');

console.log('Audio bank generation complete!');
