import { ColorSpace, mix, sRGB, to, toGamut, type PlainColorObject } from 'colorjs.io/fn';
import { cssOf, cssToDtcg, fromColorJs, toColorJs, type DtcgColor } from './dtcg';

/**
 * Tokens Studio's color modifiers: a change to a token's color kept beside its value, in
 * `$extensions["studio.tokens"].modify`, which the build applies. Applied as Tokens Studio's own
 * transform does (@tokens-studio/sd-transforms, color-modifiers), so the color checked is the one
 * that ships. `space` is where the color ends up; one that isn't known leaves the color as it is, there too.
 */
export interface Modifier {
  type: 'alpha' | 'mix' | 'lighten' | 'darken';
  /** 0 to 1. */
  amount: number;
  space: string;
  /** What `mix` mixes in. */
  color?: DtcgColor;
}

const TYPES: readonly string[] = ['alpha', 'mix', 'lighten', 'darken'];
const SPACES: readonly string[] = ['lch', 'srgb', 'p3', 'hsl'];

/** A modifier as the file writes it, with its references still in; undefined when there is none DTsanity can read. */
export function writtenModifier(extensions: Record<string, unknown> | undefined): { type: Modifier['type']; value: string; space: string; color?: string } | undefined {
  const m = (extensions?.['studio.tokens'] as { modify?: Record<string, unknown> } | undefined)?.modify;
  if (!m || typeof m !== 'object') return undefined;
  const { type, value, space, color } = m;
  if (typeof type !== 'string' || !TYPES.includes(type) || typeof space !== 'string' || !SPACES.includes(space)) return undefined;
  if (typeof value !== 'string' && typeof value !== 'number') return undefined;
  if (type === 'mix' && typeof color !== 'string') return undefined;
  return { type: type as Modifier['type'], value: String(value).trim(), space, ...(type === 'mix' ? { color: (color as string).trim() } : {}) };
}

/** Lightness moved by `amount` of the way to white, or to black. */
function shade(c: PlainColorObject, m: Modifier): PlainColorObject {
  const up = m.type === 'lighten';
  const move = (x: number, max: number) => (up ? Math.min(max, x + (max - x) * m.amount) : Math.max(0, x - x * m.amount));
  const s = to(c, m.space);
  const [a, b, d] = s.coords.map(Number) as [number, number, number];
  // In LCH the chroma shrinks along with it; in HSL lightness alone moves; in RGB spaces every channel does.
  const coords = m.space === 'lch' ? [move(a, 100), Math.max(0, b - m.amount * b), d] : m.space === 'hsl' ? [a, b, move(d, 100)] : [move(a, 1), move(b, 1), move(d, 1)];
  return { ...s, coords: coords as [number, number, number] };
}

const DTCG_NAME: Record<string, string> = { p3: 'display-p3' };

/** `color` with the modifier applied; undefined if it isn't a color. */
export function modified(color: unknown, m: Modifier): DtcgColor | undefined {
  const base = typeof color === 'string' ? cssToDtcg(color) : color;
  const c = toColorJs(base);
  if (!c) return undefined;
  const unit = Math.min(1, Math.max(0, m.amount));
  // Only the alpha changes: every other part stays as written.
  if (m.type === 'alpha' && (m.space === 'lch' || c.space === ColorSpace.get(sRGB))) return { ...(base as DtcgColor), alpha: unit };
  let out: PlainColorObject;
  if (m.type === 'alpha') out = { ...c, alpha: unit };
  else if (m.type === 'mix') {
    const other = toColorJs(m.color);
    if (!other) return undefined;
    out = mix(c, other, unit, { space: m.space });
  } else out = shade(c, m);
  return fromColorJs(toGamut(to(out, m.space)), { colorSpace: DTCG_NAME[m.space] ?? m.space });
}

/** Whether a file's text has a Tokens Studio color modifier. */
export const hasModifiers = (text: string): boolean => /"studio\.tokens"/.test(text) && /"modify"\s*:/.test(text);

const percent = (n: number) => `${Math.round(n * 1000) / 10}%`;

/** A modifier in words: “opacity 30%”, “20% darker”, “7% #ffffff mixed in”. */
export function modifierText(m: Modifier): string {
  if (m.type === 'alpha') return `opacity ${percent(m.amount)}`;
  if (m.type === 'mix') return `${percent(m.amount)} ${m.color?.hex ?? (m.color ? cssOf(m.color) : 'of another color')} mixed in`;
  return `${percent(m.amount)} ${m.type === 'lighten' ? 'lighter' : 'darker'}`;
}
