/**
 * Parent-facing copy when AI image gen fails and ClassKit placeholder is shown.
 */

export function humanizeImageGenFailure(reason?: string): string {
  const r = String(reason ?? '').toLowerCase();
  if (
    r.includes('quota') ||
    r.includes('429') ||
    r.includes('rate limit') ||
    r.includes('rate_limit')
  ) {
    return 'Gemini image quota is used up. Add billing in Google AI Studio (or wait for the daily reset), then tap Try another.';
  }
  if (r.includes('not_configured') || r.includes('unauthorized') || r.includes('401')) {
    return 'AI image gateway is not configured correctly. Check the Gemini gateway token, then try again.';
  }
  return 'AI could not create a photo look — showing a placeholder. Try again in a bit.';
}

/** True when an HTTP/body error looks like Google image quota exhaustion. */
export function isImageQuotaError(status: number, body: string): boolean {
  if (status === 429) return true;
  const b = body.toLowerCase();
  return b.includes('quota') || b.includes('rate limit') || b.includes('resource_exhausted');
}
