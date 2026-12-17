import { describe, expect, it } from 'vitest';
import {
  isBrowserImageUrl,
  resolveQuestLookThumbSrc,
} from '../ui/components/questLookThumb.js';
import { classPlateDataUrl } from '../domain/evolution/previewDataUrl.js';

describe('isBrowserImageUrl', () => {
  it('accepts data/blob/https and rejects hub .bin plates', () => {
    expect(isBrowserImageUrl('data:image/png;base64,aaa')).toBe(true);
    expect(isBrowserImageUrl('blob:https://example/1')).toBe(true);
    expect(isBrowserImageUrl('https://cdn.example/look.png')).toBe(true);
    expect(isBrowserImageUrl('https://cdn.example/geared.bin')).toBe(false);
    expect(isBrowserImageUrl('https://cdn.example/geared.bin?x=1')).toBe(false);
    expect(isBrowserImageUrl(undefined)).toBe(false);
  });
});

describe('resolveQuestLookThumbSrc', () => {
  it('prefers preview data URL over geared', () => {
    const preview = 'data:image/png;base64,abc';
    const r = resolveQuestLookThumbSrc({
      status: 'awaiting_approval',
      previewDataUrl: preview,
      gearedUrl: 'https://cdn.example/geared.bin',
      classId: 'MAGE',
    });
    expect(r).toEqual({ src: preview, showSpinner: false });
  });

  it('falls back to seed preview when live preview was stripped', () => {
    const seed = 'data:image/jpeg;base64,seed';
    const r = resolveQuestLookThumbSrc({
      status: 'ready',
      seedPreviewDataUrl: seed,
      gearedUrl: 'https://cdn.example/geared.bin',
      classId: 'MAGE',
    });
    expect(r).toEqual({ src: seed, showSpinner: false });
  });

  it('spins only while generating without a browser image', () => {
    const r = resolveQuestLookThumbSrc({
      status: 'generating',
      gearedUrl: 'https://cdn.example/geared.bin',
      classId: 'MAGE',
    });
    expect(r).toEqual({ src: undefined, showSpinner: true });
  });

  it('uses ClassKit plate when ready/awaiting without a browser raster', () => {
    const r = resolveQuestLookThumbSrc({
      status: 'awaiting_approval',
      gearedUrl: 'https://cdn.example/geared.bin',
      classId: 'MAGE',
    });
    expect(r.showSpinner).toBe(false);
    expect(r.src).toBe(classPlateDataUrl('MAGE'));
  });

  it('prefers sibling CDN preview.jpg derived from geared.bin', () => {
    const r = resolveQuestLookThumbSrc({
      status: 'ready',
      gearedUrl: 'https://cdn.kiddoji.com/evo/hh/c/q/v1/geared.bin',
      classId: 'MAGE',
    });
    expect(r).toEqual({
      src: 'https://cdn.kiddoji.com/evo/hh/c/q/v1/preview.jpg',
      showSpinner: false,
    });
  });
});
