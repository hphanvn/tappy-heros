/**
 * @vitest-environment node
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  uploadVoiceNoteToCdn,
  isVoiceCdnUploadConfigured,
} from '../adapters/cdn/uploadVoiceNote.js';

describe('uploadVoiceNoteToCdn', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns null when upload URL is not configured', async () => {
    expect(isVoiceCdnUploadConfigured({ uploadUrl: '' })).toBe(false);
    await expect(
      uploadVoiceNoteToCdn('n1', new Uint8Array([1, 2, 3]), 'hh-1', { uploadUrl: '' })
    ).resolves.toBeNull();
  });

  it('PUTs WAV bytes and returns https URL from worker JSON', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ url: 'https://cdn.kiddoji.com/voice/hh-1/n1.wav' }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const url = await uploadVoiceNoteToCdn('n1', new Uint8Array([82, 73, 70, 70]), 'hh-1', {
      uploadUrl: 'https://voice-upload.example',
      uploadToken: 'secret',
      publicBase: 'https://cdn.kiddoji.com',
    });
    expect(url).toBe('https://cdn.kiddoji.com/voice/hh-1/n1.wav');
    expect(fetchMock).toHaveBeenCalledWith(
      'https://voice-upload.example/voice/hh-1/n1',
      expect.objectContaining({
        method: 'PUT',
        headers: expect.objectContaining({
          Authorization: 'Bearer secret',
          'Content-Type': 'audio/wav',
        }),
      })
    );
  });

  it('rejects oversized WAV before fetch', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const huge = new Uint8Array(480 * 1024 + 1);
    await expect(
      uploadVoiceNoteToCdn('n1', huge, 'hh-1', { uploadUrl: 'https://voice-upload.example' })
    ).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
