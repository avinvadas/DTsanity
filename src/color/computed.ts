import { cssToDtcg, type DtcgColor } from './dtcg';

/**
 * Colors written as a formula over other tokens, once each reference in it is
 * replaced by that token's own value: `hsla(212, 100%, 47% - 21%, 1)`. Only
 * what CSS itself defines is calculated: a color function whose arguments are
 * numbers, percentages or angles, with + - * / and parentheses between them,
 * and `fn(from <color> …)` that keeps every channel and sets the alpha.
 * Anything else gives nothing: a color is never guessed.
 */

export interface Amount {
  n: number;
  unit: string;
}

const TOKEN = /\s*(?:(\d*\.?\d+(?:e[+-]?\d+)?)(%|deg)?|(calc\(|[()*/])|([+-]))/iy;

/** One argument's value; undefined for anything that isn't arithmetic on amounts of one unit. */
export function amount(text: string): Amount | undefined {
  const parts: (Amount | string)[] = [];
  TOKEN.lastIndex = 0;
  const s = text.trim();
  while (TOKEN.lastIndex < s.length) {
    const m = TOKEN.exec(s);
    if (!m) return undefined;
    parts.push(m[1] !== undefined ? { n: Number(m[1]), unit: (m[2] ?? '').toLowerCase() } : m[3] ? (m[3].length > 1 ? '(' : m[3]) : m[4]!);
  }
  let at = 0;
  const factor = (): Amount | undefined => {
    const p = parts[at++];
    if (p === '-' || p === '+') {
      const v = factor();
      return v && { n: p === '-' ? -v.n : v.n, unit: v.unit };
    }
    if (p === '(') {
      const v = sum();
      return parts[at++] === ')' ? v : undefined;
    }
    return typeof p === 'object' ? p : undefined;
  };
  const product = (): Amount | undefined => {
    let a = factor();
    while (a && (parts[at] === '*' || parts[at] === '/')) {
      const times = parts[at++] === '*';
      const b = factor();
      // One side of a product is a plain number; a divisor always is.
      if (!b || (b.unit && (a.unit || !times)) || (!times && !b.n)) return undefined;
      a = { n: times ? a.n * b.n : a.n / b.n, unit: a.unit || b.unit };
    }
    return a;
  };
  const sum = (): Amount | undefined => {
    let a = product();
    while (a && (parts[at] === '+' || parts[at] === '-')) {
      const plus = parts[at++] === '+';
      const b = product();
      if (!b || b.unit !== a.unit) return undefined;
      a = { n: plus ? a.n + b.n : a.n - b.n, unit: a.unit };
    }
    return a;
  };
  const v = sum();
  return v && at === parts.length && Number.isFinite(v.n) ? v : undefined;
}

/** The parts of `text` between commas that aren't inside parentheses. */
function byComma(text: string): string[] {
  const out = [''];
  let depth = 0;
  for (const ch of text) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && !depth) out.push('');
    else out[out.length - 1] += ch;
  }
  return out;
}

const clamp = (n: number, max: number) => Math.min(max, Math.max(0, n));
const FUNCTION = /^(rgba?|hsla?|hwb|lab|lch|oklab|oklch)\((.*)\)$/is;
const CHANNELS: Record<string, string> = { rgb: 'r g b', hsl: 'h s l', hwb: 'h w b', lab: 'l a b', lch: 'l c h', oklab: 'l a b', oklch: 'l c h' };

export function computeColor(text: string): DtcgColor | undefined {
  const m = FUNCTION.exec(text.trim());
  // Nothing left to calculate. The parser takes some text with a sum in it for a color, wrongly, so it never gets any.
  if (!m || !/[(*]|\s[-+]\s|\bfrom\b|,.*\/|\/.*,/is.test(m[2]!)) return cssToDtcg(text);
  const fn = m[1]!.toLowerCase().replace(/a$/, '');

  const from = /^\s*from\s+(.+?)\s+([a-z]\s+[a-z]\s+[a-z])\s*(?:\/([^/]+))?$/is.exec(m[2]!);
  if (from) {
    const color = cssToDtcg(from[1]!);
    if (!color || from[2]!.toLowerCase().replace(/\s+/g, ' ') !== CHANNELS[fn]) return undefined;
    const alpha = from[3] === undefined ? undefined : amount(from[3]);
    if (from[3] !== undefined && (!alpha || alpha.unit === 'deg')) return undefined;
    return alpha ? { ...color, alpha: clamp(alpha.unit ? alpha.n / 100 : alpha.n, 1) } : color;
  }

  // Arguments with arithmetic are told apart by commas only: between spaces, "a -5%" could be one or two.
  if (fn !== 'rgb' && fn !== 'hsl') return undefined;
  const args = byComma(m[2]!).map(amount);
  if (args.length < 3 || args.length > 4 || args.some((a) => !a)) return undefined;
  const [a, b, c, d] = args as [Amount, Amount, Amount, Amount | undefined];
  if (d?.unit === 'deg') return undefined;
  const alpha = d ? clamp(d.unit ? d.n / 100 : d.n, 1) : 1;
  if (fn === 'hsl') {
    if (a.unit === '%' || b.unit !== '%' || c.unit !== '%') return undefined;
    return cssToDtcg(`hsl(${a.n} ${clamp(b.n, 100)}% ${clamp(c.n, 100)}% / ${alpha})`);
  }
  if ([a, b, c].some((x) => x.unit !== a.unit || x.unit === 'deg')) return undefined;
  const channel = (x: Amount) => (x.unit ? `${clamp(x.n, 100)}%` : clamp(x.n, 255));
  return cssToDtcg(`rgb(${channel(a)} ${channel(b)} ${channel(c)} / ${alpha})`);
}

/** Whether a file's text has a color function with a reference inside. */
export const hasFormulas = (text: string): boolean => /["'](?:rgb|hsl|hwb|lab|lch|oklab|oklch)a?\([^"'\n]*\{[^{}"'\n]+\}/i.test(text);
