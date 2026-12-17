/**
 * Stock congrats TTS — rotates pre-authored kid-safe cheer WAVs.
 * Architecture: evo-congrats → stock / congrats-templates-v1 (no free-form generative speech).
 */

import type { ITtsProvider } from '../../../domain/ports/ITtsProvider.js';
import {
  decodeStockCheerWav,
  pickStockCheer,
  STOCK_CHEER_CLIPS,
} from './stockCheerBank.js';

/** Minimal WAV header + silence (16 kHz mono PCM). */
function buildSilentWav(durationMs: number): Uint8Array {
  const sampleRate = 16000;
  const samples = Math.floor((sampleRate * durationMs) / 1000);
  const dataBytes = samples * 2;
  const buf = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buf);
  const u8 = new Uint8Array(buf);
  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) u8[offset + i] = s.charCodeAt(i);
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);
  return u8;
}

export class StockCongratsTtsAdapter implements ITtsProvider {
  readonly providerId = 'stock-congrats-tts';

  async synthesize(req: {
    modelAlias: string;
    text: string;
    locale: string;
    idempotencyKey: string;
  }) {
    if (req.modelAlias === 'evo-silent') {
      return {
        wav16kMono: buildSilentWav(200),
        meta: { providerId: this.providerId, modelId: 'silent-200ms' },
      };
    }

    const clip = pickStockCheer(`${req.idempotencyKey}|${req.text}|${req.locale}`);
    return {
      wav16kMono: decodeStockCheerWav(clip),
      meta: {
        providerId: this.providerId,
        modelId: `congrats-templates-v1/${clip.id}`,
      },
    };
  }
}

export function stockCheerPhraseCount(): number {
  return STOCK_CHEER_CLIPS.length;
}
