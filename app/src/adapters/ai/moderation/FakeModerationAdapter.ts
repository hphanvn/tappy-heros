import type {
  IModerationProvider,
  ModerationCheckResult,
} from '../../../domain/ports/IModerationProvider.js';

/** Deterministic moderation for unit tests — block when marker present. */
export class FakeModerationAdapter implements IModerationProvider {
  readonly providerId = 'fake-moderation';
  /** When true, next checkImage returns blocked. */
  blockNextImage = false;
  /** Substring in text that triggers a block (default: none). */
  blockTextContains: string | null = null;

  async checkImage(_bytes: Uint8Array, _mime?: string): Promise<ModerationCheckResult> {
    if (this.blockNextImage) {
      this.blockNextImage = false;
      return { allowed: false, reason: 'fake_image_blocked', labels: ['test'] };
    }
    return { allowed: true };
  }

  async checkText(text: string): Promise<ModerationCheckResult> {
    if (this.blockTextContains && text.toLowerCase().includes(this.blockTextContains.toLowerCase())) {
      return { allowed: false, reason: 'fake_text_blocked', labels: ['test'] };
    }
    return { allowed: true };
  }
}
