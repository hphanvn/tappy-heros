import { describe, it, expect } from 'vitest';
import {
  humanizeImageGenFailure,
  isImageQuotaError,
} from '../domain/evolution/imageGenErrors.js';

describe('imageGenErrors', () => {
  it('detects quota from status and body', () => {
    expect(isImageQuotaError(429, '')).toBe(true);
    expect(isImageQuotaError(502, 'Quota exceeded for metric')).toBe(true);
    expect(isImageQuotaError(500, 'oops')).toBe(false);
  });

  it('humanizes quota for parents', () => {
    expect(humanizeImageGenFailure('gemini_image_quota')).toMatch(/quota/i);
    expect(humanizeImageGenFailure('other')).toMatch(/placeholder/i);
  });
});
