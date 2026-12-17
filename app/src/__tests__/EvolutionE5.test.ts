import { describe, it, expect, vi } from 'vitest';
import { MemoryEvolutionMetrics } from '../adapters/ai/metrics/MemoryEvolutionMetrics.js';
import {
  STORY_H,
  STORY_W,
  assertGearedOnlyShareUrl,
  buildShareWinPayload,
  buildWhatsAppShareUrl,
  composeStoryCardRgba,
  exportEvolutionStory,
  rgbaToPngBytes,
  synthesizeGearedPlateThimg1,
  thimg1ToRgba,
  validateThimg1,
} from '../domain/evolution/index.js';

const samplePayload = () =>
  buildShareWinPayload({
    childId: 'c1',
    questId: 'quest-share-1',
    questTitle: 'Clean room',
    childNickname: 'Leo',
    evolution: {
      status: 'ready',
      classId: 'WARRIOR',
      classLabel: 'Knight',
      congratsLine: 'Quest complete!',
      updatedAt: 1,
      manifest: {
        schemaVersion: 1,
        status: 'ready',
        classId: 'WARRIOR',
        classLabel: 'Knight',
        manifestVersion: 1,
        congratsLine: 'Quest complete!',
        plate: { w: 160, h: 240, cf: 'RGB565' },
        assets: {
          l1: { url: 'https://cdn.kiddoji.com/evo/l1.bin', sha256: 'a', bytes: 10 },
          geared: {
            url: 'https://cdn.kiddoji.com/evo/hh/c1/q1/geared.bin',
            sha256: 'b',
            bytes: 10,
          },
        },
      },
    },
  })!;

describe('Evolution E5 — story export (Geared only)', () => {
  it('thimg1ToRgba round-trips synthetic Geared plate', () => {
    const bin = synthesizeGearedPlateThimg1('MAGE', 16, 24);
    const header = validateThimg1(bin);
    expect(header.width).toBe(16);
    const { rgba, width, height } = thimg1ToRgba(bin);
    expect(width).toBe(16);
    expect(height).toBe(24);
    expect(rgba.byteLength).toBe(16 * 24 * 4);
    expect(rgba[3]).toBe(255);
  });

  it('composeStoryCardRgba is 1080×1920 and refuses face URLs', () => {
    const payload = samplePayload();
    const rgba = composeStoryCardRgba({ payload, classId: 'WARRIOR' });
    expect(rgba.byteLength).toBe(STORY_W * STORY_H * 4);
    // Accent bar mint-ish at top
    expect(rgba[0]).toBeGreaterThan(30);
    expect(() =>
      composeStoryCardRgba({
        payload: {
          ...payload,
          url: 'https://cdn.kiddoji.com/ephemeral/faces/raw.png',
        },
      })
    ).toThrow(/face|ephemeral/i);
  });

  it('rgbaToPngBytes emits PNG signature', () => {
    const w = 4;
    const h = 4;
    const rgba = new Uint8ClampedArray(w * h * 4);
    rgba.fill(255);
    const png = rgbaToPngBytes(rgba, w, h);
    expect([...png.slice(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
    expect(png.byteLength).toBeGreaterThan(40);
  });

  it('WhatsApp deep link carries Geared URL only', () => {
    const payload = samplePayload();
    const wa = buildWhatsAppShareUrl(payload);
    expect(wa.startsWith('https://wa.me/?text=')).toBe(true);
    const text = decodeURIComponent(wa.split('text=')[1]!);
    expect(text).toContain('geared.bin');
    expect(text).not.toMatch(/face/i);
    expect(() => assertGearedOnlyShareUrl('https://x/faces/a.png')).toThrow();
  });

  it('exportEvolutionStory whatsapp opens link + metrics', async () => {
    const metrics = new MemoryEvolutionMetrics();
    const openUrl = vi.fn();
    const payload = samplePayload();
    const result = await exportEvolutionStory(payload, 'whatsapp', { metrics, openUrl });
    expect(result).toBe('whatsapp_link');
    expect(openUrl).toHaveBeenCalledOnce();
    expect(String(openUrl.mock.calls[0]![0])).toContain('wa.me');
    expect(metrics.count('evo.share.prepared')).toBe(1);
    expect(metrics.count('evo.share.exported')).toBe(1);
    const exported = metrics.events.find((e) => e.name === 'evo.share.exported');
    expect(exported && exported.name === 'evo.share.exported' && exported.channel).toBe(
      'whatsapp'
    );
  });

  it('exportEvolutionStory instagram downloads story PNG when share unavailable', async () => {
    const metrics = new MemoryEvolutionMetrics();
    const downloadBlob = vi.fn();
    const shareFiles = vi.fn(async () => false);
    const payload = samplePayload();
    const result = await exportEvolutionStory(payload, 'instagram', {
      metrics,
      downloadBlob,
      shareFiles,
      classId: 'WARRIOR',
      gearedThimg1: synthesizeGearedPlateThimg1('WARRIOR', 32, 48),
    });
    expect(result).toBe('downloaded');
    expect(downloadBlob).toHaveBeenCalledOnce();
    const blob = downloadBlob.mock.calls[0]![0] as Blob;
    expect(blob.type).toBe('image/png');
    expect(metrics.count('evo.share.exported')).toBe(1);
  });
});
