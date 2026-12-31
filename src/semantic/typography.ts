import { ALWAYS } from '../fonts/resolve';
import { FONT_WEIGHT_NAMES } from '../legacy/types';
import { componentOf, MAY_REFERENCE, PICK_FROM, tierNames, tiersOf, type Tier } from '../model/tiers';
import type { Edit, Model, Severity, Token } from '../model/types';
import { PX_LINE_HEIGHT } from '../validate/values';
import { CLOSEST, leadsTo, words } from './pairs';

/**
 * Typography styles of one tier, each with the parts it is made of: the
 * token every part references, or its own value, and where a new reference
 * would be written. Parts are found by the DTCG composite keys and candidate
 * tokens by type, never by name.
 */

export const PARTS = [
  { key: 'fontFamily', type: 'fontFamily', label: 'Family' },
  { key: 'fontSize', type: 'dimension', label: 'Size' },
  { key: 'fontWeight', type: 'fontWeight', label: 'Weight' },
  { key: 'lineHeight', type: 'number', label: 'Line height' },
  { key: 'letterSpacing', type: 'dimension', label: 'Letter spacing' },
] as const;

export type PartKey = (typeof PARTS)[number]['key'];

const REF = /^\{([^{}]+)\}$/;
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

export interface StylePart {
  key: PartKey;
  /** The token the part references, when it is a reference. */
  ref?: string;
  /** The part as written, when it is a value of its own. */
  literal?: unknown;
  /** The resolved part. */
  value?: unknown;
}

export interface TypeStyle {
  id: string;
  token: Token;
  /** Set when the whole style is a reference to another style: its parts are that style's. */
  aliasOf?: string;
  parts: StylePart[];
  /** The resolved style; undefined when a reference is broken. */
  value?: Record<string, unknown>;
  /** Whether references can be written here (not a copy made by `$extends`). */
  editable: boolean;
  /** Set on an alias of another style: its parts are read from the style the alias leads to. */
  inherited?: boolean;
}

/** The parts written on the style an alias leads to, following aliases of aliases. */
function aliasedParts(model: Model, t: Token): Record<string, unknown> | undefined {
  const seen = new Set<string>();
  let cur: Token | undefined = t;
  while (cur?.aliasOf && !seen.has(cur.id)) {
    seen.add(cur.id);
    cur = model.tokens.get(cur.aliasOf);
  }
  return cur && !cur.aliasOf && isObj(cur.rawValue) ? cur.rawValue : undefined;
}

/**
 * A typography token's parts, as written and resolved. For an alias of
 * another style, given the model, the parts are those of the style it leads to.
 */
export function typeStyle(t: Token, model?: Model): TypeStyle {
  const value = t.resolution === 'ok' && isObj(t.value) ? t.value : undefined;
  const raw = t.aliasOf ? (model ? aliasedParts(model, t) : undefined) : isObj(t.rawValue) ? t.rawValue : undefined;
  const parts = PARTS.map(({ key }): StylePart => {
    const w = raw?.[key];
    const m = typeof w === 'string' ? REF.exec(w) : null;
    return { key, ...(m ? { ref: m[1]! } : raw && w !== undefined ? { literal: w } : {}), value: value?.[key] };
  });
  return { id: t.id, token: t, ...(t.aliasOf ? { aliasOf: t.aliasOf, inherited: true } : {}), parts, ...(value ? { value } : {}), editable: !t.extendedFrom };
}

/** Typography tokens of `tier` in `model`, in source order. */
export function typographyIds(model: Model, tier: Tier): string[] {
  const tiers = tiersOf(model);
  return [...model.tokens.values()]
    .filter((t) => t.type === 'typography' && tiers.get(t.id) === tier)
    .sort((a, b) => a.order - b.order)
    .map((t) => t.id);
}

/** Typography tokens of `tier` across every theme, in source order. */
export function typographyIdsIn(models: readonly Model[], tier: Tier): string[] {
  const seen = new Map<string, number>();
  for (const m of models) for (const id of typographyIds(m, tier)) if (!seen.has(id)) seen.set(id, m.tokens.get(id)!.order);
  return [...seen].sort((a, b) => a[1] - b[1]).map(([id]) => id);
}

export interface PartCandidate {
  id: string;
  value: unknown;
  /** Its value equals the part's own value. */
  same: boolean;
}

/**
 * Tokens a part of style `id` may point at: tokens of the part's type in a
 * tier the style may reference, that don't lead back to it. Groups whose
 * tokens other styles already use for this part come first. With `key`
 * undefined, other typography styles the whole style may alias.
 */
export function partCandidates(model: Model, id: string, key?: PartKey): { label: string; tokens: PartCandidate[] }[] {
  const tiers = tiersOf(model);
  const names = tierNames(model);
  // Parts follow the picker tiers (a semantic style's parts point at base tokens); a whole style may alias another style of its tier.
  const allowed = (key ? PICK_FROM : MAY_REFERENCE)[tiers.get(id) ?? 'semantic'];
  const type = key ? PARTS.find((p) => p.key === key)!.type : 'typography';
  const loops = leadsTo(model, id);
  const own = model.tokens.get(id);
  const literal = key && own ? typeStyle(own, model).parts.find((p) => p.key === key)?.literal : undefined;
  const used = new Set<string>();
  if (key)
    for (const t of model.tokens.values()) {
      if (t.type !== 'typography' || t.id === id) continue;
      const ref = typeStyle(t).parts.find((p) => p.key === key)?.ref;
      if (ref) used.add(ref);
    }
  const groups = new Map<string, { used: boolean; rank: number; order: number; tokens: PartCandidate[] }>();
  for (const t of model.tokens.values()) {
    const tier = tiers.get(t.id)!;
    if (t.type !== type || t.resolution !== 'ok' || t.id === id || loops.has(t.id) || !allowed.includes(tier)) continue;
    const label = [names[tier], t.path.slice(0, -1).join('.') || 'top level'].filter(Boolean).join(' · ');
    const g = groups.get(label) ?? { used: false, rank: allowed.indexOf(tier), order: t.order, tokens: [] };
    g.used ||= used.has(t.id);
    g.order = Math.min(g.order, t.order);
    g.tokens.push({ id: t.id, value: t.value, same: literal !== undefined && sameValue(key!, literal, t.value) });
    groups.set(label, g);
  }
  return [...groups]
    .sort(([, a], [, b]) => Number(b.used) - Number(a.used) || a.rank - b.rank || a.order - b.order)
    .map(([label, g]) => ({ label, tokens: g.tokens.sort((a, b) => model.tokens.get(a.id)!.order - model.tokens.get(b.id)!.order) }));
}

/**
 * Whether a number is near enough to be offered in place of another. Sizes
 * and line heights: less than 10% apart, the step under which sizes are hard
 * to tell apart. Weights: half a step. Letter spacing is so small that a
 * share of it says little: 0.2px, or 0.01 of the unit it is written in.
 */
function nearPart(key: PartKey, a: number, b: number, unit: string): boolean {
  if (a === b) return true;
  const apart = Math.round(Math.abs(a - b) * 1e4) / 1e4;
  if (key === 'fontWeight') return apart <= 50;
  if (key === 'letterSpacing') return apart <= (unit === 'px' ? 0.2 : unit === '%' ? 1 : 0.01);
  return a > 0 && b > 0 && Math.max(a, b) / Math.min(a, b) < MIN_STEP;
}

/**
 * The base tokens closest to a part written as a value of its own, nearest
 * first, for the top of its menu: by size, weight, line height or spacing.
 * Only those near enough to pass for it (see `nearPart`); with none, nothing
 * is offered. A typeface has no distance, so only the same family is
 * offered. Lengths whose units can't be compared (`em` with `px`) are left out.
 */
export function closestParts(model: Model, key: PartKey, literal: unknown, candidates: readonly PartCandidate[], count = CLOSEST): PartCandidate[] {
  const tiers = tiersOf(model);
  const base = candidates.filter((c) => tiers.get(c.id) === 'base');
  const num = (v: unknown): { n: number; unit: string } | undefined => {
    if (key === 'fontWeight' || key === 'lineHeight') {
      const n = Number(key === 'fontWeight' ? weight(v) : v);
      return Number.isFinite(n) ? { n, unit: '' } : undefined;
    }
    const px = sizePx(v);
    if (px !== undefined) return { n: px, unit: 'px' };
    const m = /^(-?[\d.]+)(\D+)$/.exec(dimension(v));
    return m ? { n: Number(m[1]), unit: m[2]! } : undefined;
  };
  if (key === 'fontFamily') return base.filter((c) => c.same).slice(0, count);
  const at = num(literal);
  if (!at) return [];
  return base
    .flatMap((c) => {
      const v = num(c.value);
      return v && v.unit === at.unit && nearPart(key, at.n, v.n, at.unit) ? [{ c, d: Math.abs(v.n - at.n) }] : [];
    })
    .sort((a, b) => a.d - b.d)
    .slice(0, count)
    .map(({ c }) => c);
}

/**
 * The edits that point part `key` of style `id` at `target` (or, with `key`
 * undefined, the whole style), in every model given — every theme the
 * caller shows the part in — in the file and mode each reads it from.
 * Only the reference changes; no value is written. A part of a style that
 * is an alias of another is written by giving the style its own parts:
 * those of the style it led to, with this part changed.
 */
export function pointPart(models: readonly Model[], id: string, key: PartKey | undefined, target: string): Edit[] {
  const edits = new Map<string, Edit>();
  for (const m of models) {
    const t = m.tokens.get(id);
    if (!t || t.extendedFrom) continue;
    if (key && t.aliasOf) {
      const parts = aliasedParts(m, t);
      if (!parts) continue;
      const path = [...t.keyPath, ...t.valuePath];
      edits.set(`${t.fileId}|${path.join('\u0000')}`, { fileId: t.fileId, path, value: { ...parts, [key]: `{${target}}` } });
      continue;
    }
    if (key && !isObj(t.rawValue)) continue;
    const path = [...t.keyPath, ...t.valuePath, ...(key ? [key] : [])];
    edits.set(`${t.fileId}|${path.join('\u0000')}`, { fileId: t.fileId, path, value: `{${target}}` });
  }
  return [...edits.values()];
}

/** A part's value as people write it: `1.5rem`, `Inter, sans-serif`, `600`. */
export function formatPart(v: unknown): string {
  if (v === undefined) return '—';
  if (Array.isArray(v)) return v.join(', ');
  if (isObj(v) && 'value' in v) return `${v.value}${typeof v.unit === 'string' ? v.unit : ''}`;
  return typeof v === 'string' ? v : JSON.stringify(v);
}

const weight = (v: unknown) => (typeof v === 'string' ? (FONT_WEIGHT_NAMES[v.toLowerCase().replace(/[\s_]+/g, '-')] ?? v) : v);
/** The families of a stack, in order, however it is written. */
export const families = (v: unknown) => (Array.isArray(v) ? v.map(String) : typeof v === 'string' ? v.split(',').map((s) => s.trim().replace(/^["']|["']$/g, '')) : []);
const dimension = (v: unknown) => {
  if (isObj(v)) return `${Number(v.value)}${v.unit}`;
  const m = typeof v === 'string' ? /^(-?(?:\d+(?:\.\d+)?|\.\d+))\s*([a-z%]*)$/i.exec(v.trim()) : null;
  return m ? `${Number(m[1])}${m[2] || 'px'}` : typeof v === 'number' ? `${v}px` : String(v);
};

/** Whether two values of a part are the same, however each is written. */
export function sameValue(key: PartKey, a: unknown, b: unknown): boolean {
  switch (key) {
    case 'fontFamily':
      return families(a).join('\u0000').toLowerCase() === families(b).join('\u0000').toLowerCase();
    case 'fontWeight':
      return String(weight(a)) === String(weight(b));
    case 'lineHeight':
      return Number(a) === Number(b);
    default:
      return dimension(a) === dimension(b) || (Number.parseFloat(dimension(a)) === 0 && Number.parseFloat(dimension(b)) === 0);
  }
}

/** A stack as CSS: names quoted, kinds of typeface as keywords. */
export const cssFamilies = (stack: readonly string[]) => stack.map((f) => (ALWAYS.has(f.toLowerCase()) ? f : `"${f.replace(/["\\]/g, '')}"`)).join(', ');

/** CSS that renders a resolved style. Values the browser rejects are dropped by it. */
export function styleCss(v: Record<string, unknown>): Partial<Record<'fontFamily' | 'fontSize' | 'fontWeight' | 'lineHeight' | 'letterSpacing', string>> {
  const css: ReturnType<typeof styleCss> = {};
  const fam = families(v.fontFamily);
  if (fam.length) css.fontFamily = cssFamilies(fam);
  if (v.fontSize !== undefined) css.fontSize = dimension(v.fontSize);
  if (v.fontWeight !== undefined) css.fontWeight = String(weight(v.fontWeight));
  // Drawn as the line height check reads it: a number this large is pixels, not a multiplier.
  if (typeof v.lineHeight === 'number') css.lineHeight = v.lineHeight >= PX_LINE_HEIGHT ? `${v.lineHeight}px` : String(v.lineHeight);
  if (v.letterSpacing !== undefined) css.letterSpacing = dimension(v.letterSpacing);
  return css;
}

/** The root font size `rem` is read against. */
export const ROOT_PX = 16;

/** A font size in px, when it is in px or rem. */
export function sizePx(v: unknown): number | undefined {
  const d = dimension(v);
  const m = /^(-?(?:\d+(?:\.\d+)?|\.\d+))(px|rem)$/.exec(d);
  if (!m) return undefined;
  const n = Number(m[1]);
  return Math.round((m[2] === 'rem' ? n * ROOT_PX : n) * 100) / 100;
}

export interface RangeNote {
  severity: Severity;
  code: 'same' | 'close' | 'small';
  /** The styles the note is about. */
  ids: string[];
  message: string;
}

/** Styles below this size are hard to read. */
export const MIN_PX = 12;
/** Neighbouring sizes closer than this ratio, with the same family and weight, are hard to tell apart. */
export const MIN_STEP = 1.1;

/**
 * Checks across a whole range of styles, as resolved in one mode: styles
 * that look the same, neighbouring sizes too close to tell apart, and text
 * too small to read. A style that is an alias of another is meant to look
 * the same, so it is left out of the comparisons.
 */
export function rangeNotes(styles: readonly { id: string; aliasOf?: string; value?: Record<string, unknown> }[]): RangeNote[] {
  const notes: RangeNote[] = [];
  const own = styles.filter((s) => s.value && !s.aliasOf);
  const looks = new Map<string, string[]>();
  for (const s of own) {
    const key = JSON.stringify(styleCss(s.value!));
    looks.set(key, [...(looks.get(key) ?? []), s.id]);
  }
  for (const ids of looks.values())
    if (ids.length > 1) notes.push({ severity: 'warning', code: 'same', ids, message: `${ids.join(', ')} look the same: every part resolves to the same value.` });
  const same = new Set([...looks.values()].filter((ids) => ids.length > 1).flatMap((ids) => ids.slice(1)));
  const sized = own
    .filter((s) => !same.has(s.id))
    .map((s) => ({ s, px: sizePx(s.value!.fontSize), css: styleCss(s.value!) }))
    .filter((x): x is typeof x & { px: number } => x.px !== undefined && x.px > 0)
    .sort((a, b) => b.px - a.px);
  for (let i = 1; i < sized.length; i++) {
    const [a, b] = [sized[i - 1]!, sized[i]!];
    if (a.css.fontWeight === b.css.fontWeight && a.css.fontFamily === b.css.fontFamily && a.px / b.px < MIN_STEP && JSON.stringify(a.css) !== JSON.stringify(b.css)) {
      notes.push({
        severity: 'warning',
        code: 'close',
        ids: [a.s.id, b.s.id],
        message: `${a.s.id} (${a.px}px) and ${b.s.id} (${b.px}px) are less than ${Math.round((MIN_STEP - 1) * 100)}% apart in size, with the same family and weight: hard to tell apart.`,
      });
    }
  }
  for (const x of sized) if (x.px < MIN_PX) notes.push({ severity: 'warning', code: 'small', ids: [x.s.id], message: `${x.s.id} is ${x.px}px; text under ${MIN_PX}px is hard to read.` });
  return notes;
}

/**
 * Type roles from the top of the hierarchy down, by the words that name
 * them. A style takes the highest role named anywhere in its name, so
 * `heading.display` is a display style. Styles that name no role sit with
 * body text.
 */
const ROLES: readonly (readonly string[])[] = [
  ['display', 'hero', 'jumbo', 'giant'],
  ['headline', 'heading', 'header', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'],
  ['title'],
  ['subtitle', 'subheading', 'subhead', 'subheader', 'lead', 'lede', 'intro', 'eyebrow'],
  ['body', 'paragraph', 'copy', 'p'],
  ['label', 'button', 'action', 'ui', 'input'],
  ['caption', 'footnote', 'overline', 'helper', 'legal', 'micro', 'fine'],
  ['code', 'mono', 'monospace', 'pre'],
];
const BODY_RANK = 4;
const roleRank = (ws: readonly string[]) => Math.min(...ws.map((w) => ROLES.findIndex((r) => r.includes(w))).filter((i) => i >= 0), Infinity);

/** Size words, largest first: `2xl` before `xl`, `large` before `medium`. */
const SIZE_WORDS: readonly (readonly string[])[] = [
  ['6xl', 'xxxxxxl'],
  ['5xl', 'xxxxxl'],
  ['4xl', 'xxxxl'],
  ['3xl', 'xxxl'],
  ['2xl', 'xxl'],
  ['xl', 'xlarge', 'extralarge'],
  ['lg', 'l', 'large', 'big'],
  ['md', 'm', 'medium', 'base', 'default', 'regular', 'normal'],
  ['sm', 's', 'small'],
  ['xs', 'xsmall', 'extrasmall', 'tiny'],
  ['2xs', 'xxs'],
  ['3xs', 'xxxs'],
];
const sizeWord = (w: string) => SIZE_WORDS.findIndex((x) => x.includes(w));

/**
 * Where a style's name puts it within its family, smaller first: a size
 * word (`xl` before `md`), a heading level (`h1`, `heading.1` before 2), or
 * a numbered step, larger first (`scale.800` before `100`, `heading-07`
 * before `01`).
 */
function nameStep(ws: readonly string[]): { step?: number; family: string } {
  let step: number | undefined;
  const rest: string[] = [];
  ws.forEach((w, i) => {
    const size = sizeWord(w);
    const level = /^h([1-6])$/.exec(w);
    if (size >= 0) step = size;
    else if (level) step = Number(level[1]);
    else if (/^\d+$/.test(w)) {
      const n = Number(w);
      // A lone 1–6 right after a heading word is a level; any other number is a step on a scale.
      const isLevel = !w.startsWith('0') && n >= 1 && n <= 6 && ROLES[1]!.includes(ws[i - 1] ?? '');
      step = isLevel ? n : -n;
    } else rest.push(w);
  });
  return { step, family: rest.join('.') };
}

/**
 * Order typography styles by hierarchy: display first, then headings,
 * titles, subtitles, body, labels, captions and code. Each family of
 * styles (`body`, `body.short`) stays together, in the order of the files,
 * and runs from its largest step to its smallest, by the size or level its
 * name gives or else by font size (`px`, -1 when unknown).
 */
export function orderStyles<T extends { id: string; px: number; order: number }>(items: readonly T[]): T[] {
  const info = new Map(
    items.map((x) => {
      const ws = words(x.id);
      const rank = roleRank(ws);
      const named = nameStep(ws);
      // A name with no step is one of its group's members (`brand.a`, `brand.b`): its family is the group.
      const family = named.step === undefined ? x.id.split('.').slice(0, -1).join('.') : named.family;
      return [x, { rank: rank === Infinity ? BODY_RANK + 0.5 : rank, step: named.step, family }] as const;
    }),
  );
  const familyAt = new Map<string, number>();
  for (const x of [...items].sort((a, b) => a.order - b.order)) {
    const f = info.get(x)!.family;
    if (!familyAt.has(f)) familyAt.set(f, x.order);
  }
  return [...items].sort((a, b) => {
    const A = info.get(a)!;
    const B = info.get(b)!;
    if (A.rank !== B.rank) return A.rank - B.rank;
    if (A.family !== B.family) return familyAt.get(A.family)! - familyAt.get(B.family)!;
    if (A.step !== undefined && B.step !== undefined && A.step !== B.step) return A.step - B.step;
    return b.px - a.px || a.order - b.order;
  });
}

/**
 * The typeface a set's running text is in, for samples that show no style of
 * their own, such as color pairs: that of most of its body styles, or else of
 * most styles that aren't code; with no styles, a font family token, one named
 * for text first. Undefined when the set names no typeface.
 */
export function textFamilies(model: Model): string[] | undefined {
  const tokens = [...model.tokens.values()].sort((a, b) => a.order - b.order);
  const code = ROLES.length - 1;
  const styles = tokens.flatMap((t) => {
    const fam = t.type === 'typography' && t.resolution === 'ok' && isObj(t.value) ? families(t.value.fontFamily) : [];
    return fam.length ? [{ fam, rank: roleRank(words(t.id)) }] : [];
  });
  const most = (list: typeof styles) => {
    const by = new Map<string, { fam: string[]; n: number }>();
    for (const { fam } of list) by.set(fam.join('\u0000'), { fam, n: (by.get(fam.join('\u0000'))?.n ?? 0) + 1 });
    return [...by.values()].sort((a, b) => b.n - a.n)[0]?.fam;
  };
  const found = most(styles.filter((s) => s.rank === BODY_RANK)) ?? most(styles.filter((s) => s.rank !== code)) ?? most(styles);
  if (found) return found;
  const named = tokens.flatMap((t) => {
    const fam = t.type === 'fontFamily' && t.resolution === 'ok' ? families(t.value) : [];
    return fam.length ? [{ fam, ws: words(t.id) }] : [];
  });
  const is = (list: readonly string[]) => named.find((x) => x.ws.some((w) => list.includes(w)))?.fam;
  return is(['body', 'text', 'paragraph', 'copy']) ?? is(['sans', 'base', 'default', 'primary', 'main']) ?? named.find((x) => !x.ws.some((w) => ROLES[code]!.includes(w)))?.fam ?? named[0]?.fam;
}

/**
 * The typeface a component's text is in, for the samples of its color pairs:
 * that of the component's own typography or font family tokens, by the use
 * its color is named for (`card.text.title` is shown as
 * `card.typography.title`). Undefined when the component has none, or when
 * several typefaces fit equally well.
 */
export function componentFamilies(model: Model, fg: string): string[] | undefined {
  const tiers = tiersOf(model);
  const t = model.tokens.get(fg);
  if (!t || tiers.get(fg) !== 'component') return undefined;
  const component = componentOf(t);
  const uses = new Set(words(t.path.slice(t.path.indexOf(component) + 1).join('.')));
  let best = -1;
  let found = new Map<string, string[]>();
  for (const s of model.tokens.values()) {
    if ((s.type !== 'typography' && s.type !== 'fontFamily') || s.resolution !== 'ok' || tiers.get(s.id) === 'base' || !s.path.includes(component)) continue;
    const fam = families(s.type === 'typography' ? (isObj(s.value) ? s.value.fontFamily : undefined) : s.value);
    if (!fam.length) continue;
    const score = new Set(words(s.path.slice(s.path.indexOf(component) + 1).join('.')).filter((w) => uses.has(w))).size;
    if (score > best) [best, found] = [score, new Map()];
    if (score === best) found.set(fam.join('\u0000').toLowerCase(), fam);
  }
  return found.size === 1 ? [...found.values()][0] : undefined;
}
