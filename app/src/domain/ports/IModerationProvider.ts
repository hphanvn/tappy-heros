/**
 * Optional content-safety port for Evolution (face + text briefs).
 * Domain never imports vendor moderation SDKs.
 */

export interface ModerationCheckResult {
  allowed: boolean;
  reason?: string;
  labels?: string[];
}

export interface IModerationProvider {
  readonly providerId: string;
  checkImage?(bytes: Uint8Array, mime?: string): Promise<ModerationCheckResult>;
  checkText?(text: string): Promise<ModerationCheckResult>;
}
