/**
 * Tiny message formatter — dotted paths + `{name}` interpolation.
 * Missing keys fall back to English, then the key itself.
 */

export type MessageTree = { [key: string]: string | MessageTree };

export function getMessageByPath(tree: MessageTree, path: string): string | undefined {
  const parts = path.split('.');
  let cur: string | MessageTree | undefined = tree;
  for (const part of parts) {
    if (cur == null || typeof cur === 'string') return undefined;
    cur = cur[part];
  }
  return typeof cur === 'string' ? cur : undefined;
}

export function interpolate(
  template: string,
  vars?: Record<string, string | number>
): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => {
    const value = vars[name];
    return value == null ? match : String(value);
  });
}

export function formatMessage(
  primary: MessageTree,
  fallback: MessageTree,
  path: string,
  vars?: Record<string, string | number>
): string {
  const raw = getMessageByPath(primary, path) ?? getMessageByPath(fallback, path) ?? path;
  return interpolate(raw, vars);
}
