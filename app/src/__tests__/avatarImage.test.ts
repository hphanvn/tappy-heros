import { describe, it, expect } from 'vitest';
import { dataUrlMime, dataUrlToBytes } from '../lib/avatarImage.js';

describe('avatarImage dataUrl helpers', () => {
  it('decodes base64 JPEG data URLs for Evolution face bytes', () => {
    const raw = new Uint8Array([255, 216, 255, 224, 1, 2, 3]);
    let bin = '';
    for (let i = 0; i < raw.length; i++) bin += String.fromCharCode(raw[i]!);
    const dataUrl = `data:image/jpeg;base64,${btoa(bin)}`;
    const bytes = dataUrlToBytes(dataUrl);
    expect(bytes).not.toBeNull();
    expect([...bytes!]).toEqual([...raw]);
    expect(dataUrlMime(dataUrl)).toBe('image/jpeg');
  });

  it('returns null for non-data URLs', () => {
    expect(dataUrlToBytes('https://cdn.example/a.jpg')).toBeNull();
  });
});
