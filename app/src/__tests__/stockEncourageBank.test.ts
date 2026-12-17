import { describe, expect, it } from 'vitest';
import {
  STOCK_ENCOURAGE_CLIPS,
  decodeStockEncourageWav,
  pickStockEncourage,
} from '../adapters/ai/tts/stockEncourageBank.js';

describe('stockEncourageBank', () => {
  it('ships multiple kid-safe timeout phrases', () => {
    expect(STOCK_ENCOURAGE_CLIPS.length).toBeGreaterThanOrEqual(4);
    const phrases = STOCK_ENCOURAGE_CLIPS.map((c) => c.phrase).join(' ');
    expect(phrases).toMatch(/next time/i);
    expect(phrases).toMatch(/no worries|don't worry|that's okay|nice try|you've got this|keep going/i);
  });

  it('decodes WAV bytes with RIFF header', () => {
    const clip = STOCK_ENCOURAGE_CLIPS[0]!;
    const wav = decodeStockEncourageWav(clip);
    expect(wav.byteLength).toBeGreaterThan(44);
    expect(String.fromCharCode(wav[0], wav[1], wav[2], wav[3])).toBe('RIFF');
  });

  it('picks stably from a seed', () => {
    expect(pickStockEncourage('quest-a').id).toBe(pickStockEncourage('quest-a').id);
    // Different seeds usually diverge across a 6-clip bank.
    const ids = new Set(
      ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((s) => pickStockEncourage(s).id)
    );
    expect(ids.size).toBeGreaterThan(1);
  });
});
