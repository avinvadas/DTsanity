import { colorInfo } from '../color/format';
import { LEGACY_EXT, VALUE_EXTRAS } from '../legacy/types';
import { convertLegacyValue } from '../legacy/values';
import type { Token } from '../model/types';
import { ALL_THEMES, type AppState } from './app';
import { agentState, changedIn, changes, compare, hasChanges, originalState, sameColor, type Comparison } from './compare';
import { keep } from './keep';
import { pairsOf } from './pairs';
import { createStore } from './store';

/**
 * What a change altered, for the views to show nothing else: tokens whose
 * value comes out different, and pairs drawn in different colors. A value
 * that is only written another way hasn't changed.
 */

/** Whether the compared views show only what changed. The page's own choice, kept nowhere. */
export const onlyChanges = createStore<{ on: boolean }>({ on: false });

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const asColor = (v: unknown) => ((typeof v === 'string' ? /^(#|[a-z-]+\()/i.test(v) : isObj(v) && 'colorSpace' in v) ? colorInfo(v, true) : undefined);
/** One text for the ways to write a plain value: 4px as text or as a number with its unit, a list of fonts or its names. */
const plain = (v: unknown): string | undefined =>
  typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean'
    ? String(v).trim()
    : isObj(v) && typeof v.value === 'number' && typeof v.unit === 'string'
      ? `${v.value}${v.unit}`
      : Array.isArray(v) && v.every((x) => typeof x === 'string')
        ? v.join(', ')
        : undefined;

/** Whether two values come out the same, however each is written: the colors within them included. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  const [x, y] = [asColor(a), asColor(b)];
  if (x && y) return sameColor(x, y);
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => sameValue(v, b[i]));
  const [p, q] = [plain(a), plain(b)];
  if (p !== undefined && q !== undefined) return p === q;
  // A part left out is the same as one that says there is none.
  if (a === undefined || b === undefined) return /^(none|0(px|rem)?|false)$/i.test(p ?? q ?? '');
  if (!isObj(a) || !isObj(b)) return false;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) => sameValue(a[k], b[k]));
}

/** What a token says itself, apart from what it points at. */
export const writtenAs = (t: Token | undefined) => (t ? JSON.stringify([t.rawValue, t.modeAlpha ?? null, t.modifier ?? null]) : undefined);
export const shownValue = (t: Token) => (t.resolution === 'broken' ? t.rawValue : t.value);
/** Parts of a text style DTCG has no place for (uppercase, paragraph spacing), where a fix has moved them: beside the value. */
const movedParts = (t: Token): Record<string, unknown> => {
  const parts = (t.extensions?.[LEGACY_EXT] as Record<string, unknown> | undefined)?.[VALUE_EXTRAS];
  return isObj(parts) ? parts : {};
};
/** A token's value without the parts that are only moved in the other version, still written the same. */
function comparedValue(t: Token, other: Token): unknown {
  const v = shownValue(t);
  const moved = movedParts(other);
  const raw = t.rawValue;
  if (!isObj(v) || !isObj(raw) || !Object.keys(moved).length) return v;
  return Object.fromEntries(Object.entries(v).filter(([k]) => !(k in moved && sameValue(raw[k], moved[k]))));
}

/** Whether a token gives the same value on both sides. Where the texts differ, both are read as the format writes that type: 320 as 320px, a list of fonts, a shadow's older parts. */
export function sameToken(was: Token, now: Token): boolean {
  const [a, b] = [comparedValue(was, now), comparedValue(now, was)];
  if (sameValue(a, b)) return true;
  const type = now.type ?? was.type;
  const read = (v: unknown) => convertLegacyValue(type, v, () => {});
  if (sameValue(read(a), read(b))) return true;
  // A text style's line height and spacing can be read against its size, or each by itself.
  if (type !== 'typography' || !isObj(a) || !isObj(b)) return false;
  const parts = (v: Record<string, unknown>) => Object.fromEntries(Object.entries(v).map(([k, x]) => [k, STYLE_PARTS[k] ? convertLegacyValue(STYLE_PARTS[k], x, () => {}) : x]));
  return sameValue(parts(a), parts(b));
}
const STYLE_PARTS: Record<string, string> = { fontFamily: 'fontFamily', fontSize: 'dimension', fontWeight: 'fontWeight', letterSpacing: 'dimension', lineHeight: 'number' };

function tokenChanged(c: Comparison, id: string, theme: number): boolean {
  if (c.before.color(id, theme) || c.after.color(id, theme)) return changedIn(c, id, theme);
  const [was, now] = [c.before, c.after].map((side) => side.models[theme]?.tokens.get(id));
  if (!was || !now) return was !== now;
  return !sameToken(was, now);
}

export interface Changed {
  /** Every token that comes out different, with the themes it does in, by their place in the list of themes. */
  tokens: ReadonlyMap<string, ReadonlySet<number>>;
  /** The pairs drawn in different colors in some theme: also where only the surface beneath a see-through one changed. */
  pairs: ReadonlySet<string>;
  /** Tokens no theme has anymore: they have no row to show the change in. */
  gone: readonly string[];
}

/** How much of what a view shows changed. */
export interface ViewChanges {
  n: number;
  total: number;
  /** What is counted: “token”, “pair”. */
  what: string;
  /** The one theme it is counted in, when there are others. */
  theme?: string;
}

const kept = keep<Changed>(1);
const keptAgents = keep<Changed>(1);

export function changedOf(s: AppState): Changed {
  return kept([s.files, s.themes, s.themeModels, s.model, s.settings, s.baseline, s.pairEdits], () => {
    if (!hasChanges(s)) return { tokens: new Map(), pairs: new Set(), gone: [] };
    const now = findChanged(s);
    if (!s.baseline?.review) return now;
    // In a review, what the agent changed stays listed once it is put back: the choice can still be taken back.
    const agents = agentChanges(s);
    const tokens = new Map([...now.tokens].map(([id, at]) => [id, new Set(at)]));
    for (const [id, at] of agents.tokens) tokens.set(id, new Set([...(tokens.get(id) ?? []), ...at]));
    return { ...now, tokens, pairs: new Set([...now.pairs, ...agents.pairs]) };
  });
}

/** In a review: what the agent changed, whatever the person did with it since. */
export const agentChanges = (s: AppState): Changed => keptAgents([s.baseline, s.themes, s.settings, s.pairEdits, s.files.length], () => findChanged(agentState(s)));

function findChanged(s: AppState): Changed {
  const tokens = new Map<string, Set<number>>();
  const pairs = new Set<string>();
  const c = compare(s);
  c.themes.forEach((_, t) => {
    const ids = new Set([c.after, c.before].flatMap((side) => [...(side.models[t]?.tokens.keys() ?? [])]));
    for (const id of ids) if (tokenChanged(c, id, t)) tokens.set(id, (tokens.get(id) ?? new Set()).add(t));
  });
  const was = new Map(pairsOf(originalState(s)).rows.map((r) => [r.pair.id, r.seen.normal]));
  for (const { pair, seen } of pairsOf(s).rows) {
    const old = was.get(pair.id);
    const differs = (i: number) => {
      const [a, b] = [old?.[i], seen.normal[i]];
      return !a || !b ? a !== b : !sameColor(a.bg, b.bg) || !sameColor(a.shown, b.shown);
    };
    if (!old || seen.normal.some((_, i) => differs(i))) pairs.add(pair.id);
  }
  return { tokens, pairs, gone: [...tokens.keys()].filter((id) => !c.after.models.some((m) => m.tokens.has(id))) };
}

/** The changed tokens that aren't colors, or hold one within them: how many come out different, and how many one version doesn't have. */
export function otherChanges(s: AppState): { different: number; oneSided: number } {
  const c = compare(s);
  const colors = new Set(changes(c).map((x) => x.id));
  const others = [...changedOf(s).tokens.keys()].filter((id) => !colors.has(id));
  const inBoth = (id: string) => [c.before, c.after].every((side) => side.models.some((m) => m.tokens.has(id)));
  const different = others.filter(inBoth).length;
  return { different, oneSided: others.length - different };
}

/** The changes a view is to keep to; nothing when it shows everything, as one does where nothing changed. */
export function changesShown(s: AppState, count: (c: Changed) => ViewChanges): Changed | undefined {
  if (!onlyChanges.get().on || !hasChanges(s)) return undefined;
  const c = changedOf(s);
  return count(c).n ? c : undefined;
}

/** The name of the one theme on screen, when the set has others. */
export const themeOnScreen = (s: AppState): string | undefined => (s.activeTheme !== ALL_THEMES && s.themeModels.length > 1 ? s.themeModels.find((m) => m.theme.id === s.activeTheme)?.theme.name : undefined);

/** The themes on screen, by their place in the list: the one picked, else all. */
export function themesOnScreen(s: AppState): number[] {
  const all = s.themeModels.length ? s.themeModels.map((_, i) => i) : [0];
  const picked = s.themeModels.findIndex((m) => m.theme.id === s.activeTheme);
  return s.activeTheme === ALL_THEMES || picked < 0 ? all : [picked];
}
