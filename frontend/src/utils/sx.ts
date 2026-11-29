import type { CSSProperties } from 'react';

/**
 * Turn an inline CSS string (as written in the site mockup, e.g.
 * "--c:#34e3b5;--d:0.18s") into a React style object. Custom properties are
 * kept as-is; normal properties are camel-cased.
 */
export function sx(css: string): CSSProperties {
  const out: Record<string, string> = {};
  for (const part of css.split(';')) {
    const i = part.indexOf(':');
    if (i < 0) continue;
    let key = part.slice(0, i).trim();
    const value = part.slice(i + 1).trim();
    if (!key) continue;
    if (!key.startsWith('--')) key = key.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
    out[key] = value;
  }
  return out as CSSProperties;
}
