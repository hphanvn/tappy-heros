import React from 'react';

/**
 * Interpolate React nodes into a translated template: `rich(t('k'), { app: <b>X</b> })`.
 * Placeholders without a matching node are left as literal `{name}`.
 */
export function rich(template: string, nodes: Record<string, React.ReactNode>): React.ReactNode {
  const parts = template.split(/(\{\w+\})/g);
  return parts.map((part, i) => {
    const m = /^\{(\w+)\}$/.exec(part);
    if (m && m[1] in nodes) {
      return <React.Fragment key={i}>{nodes[m[1]]}</React.Fragment>;
    }
    return part ? <React.Fragment key={i}>{part}</React.Fragment> : null;
  });
}
