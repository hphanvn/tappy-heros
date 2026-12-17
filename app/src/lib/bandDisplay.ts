/** Short mid-truncate for list chips: 04A1…E5F6 */
export function formatBandUidShort(uid: string): string {
  const cleaned = uid.replace(/[^0-9A-Fa-f]/g, '').toUpperCase();
  if (cleaned.length <= 8) return cleaned;
  return `${cleaned.slice(0, 4)}…${cleaned.slice(-4)}`;
}

export function ageBracketLabel(bracket: string): string {
  switch (bracket) {
    case 'EARLY_3_5':
      return '3–5';
    case 'PRIMARY_6_8':
      return '6–8';
    case 'PRETEEN_9_12':
      return '9–12';
    default:
      return bracket;
  }
}
