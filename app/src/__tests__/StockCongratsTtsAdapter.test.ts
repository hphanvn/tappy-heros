import { describe, expect, it } from 'vitest';
import { StockCongratsTtsAdapter } from '../adapters/ai/tts/StockCongratsTtsAdapter.js';
import {
  pickStockCheer,
  STOCK_CHEER_CLIPS,
} from '../adapters/ai/tts/stockCheerBank.js';

describe('StockCongratsTtsAdapter', () => {
  it('ships eight kid-safe cheer phrases', () => {
    expect(STOCK_CHEER_CLIPS.length).toBe(8);
    expect(STOCK_CHEER_CLIPS.map((c) => c.phrase)).toEqual([
      'Good job!',
      'Well done!',
      'You did it!',
      'Awesome!',
      'Nice work!',
      'Way to go!',
      'High five!',
      'Super star!',
    ]);
  });

  it('picks a stable clip for the same seed', () => {
    const a = pickStockCheer('quest-abc');
    const b = pickStockCheer('quest-abc');
    expect(a.id).toBe(b.id);
  });

  it('returns a real WAV for evo-congrats', async () => {
    const tts = new StockCongratsTtsAdapter();
    const out = await tts.synthesize({
      modelAlias: 'evo-congrats',
      text: 'Sparkle Shield unlocked!',
      locale: 'en-US',
      idempotencyKey: 'job-1',
    });
    expect(out.wav16kMono.byteLength).toBeGreaterThan(44);
    expect(String.fromCharCode(...out.wav16kMono.slice(0, 4))).toBe('RIFF');
    expect(out.meta.modelId.startsWith('congrats-templates-v1/')).toBe(true);
  });

  it('returns short silence for evo-silent', async () => {
    const tts = new StockCongratsTtsAdapter();
    const out = await tts.synthesize({
      modelAlias: 'evo-silent',
      text: '',
      locale: 'en-US',
      idempotencyKey: 'silent',
    });
    // 200 ms @ 16 kHz mono s16 + 44-byte header ≈ 6444 bytes
    expect(out.wav16kMono.byteLength).toBe(44 + 16000 * 2 * 0.2);
  });
});
