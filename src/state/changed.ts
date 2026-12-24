import { colorInfo } from '../color/format';
import type { Token } from '../model/types';
import { ALL_THEMES, type AppState } from './app';
import { changedIn, compare, hasChanges, originalState, sameColor, type Comparison } from './compare';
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
  const [p, q] = [plain(a), plain(b)];
  if (p !== undefined || q !== undefined) return p === q;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((v, i) => sameValue(v, b[i]));
  if (!isObj(a) || !isObj(b)) return false;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) => sameValue(a[k], b[k]));
}

const shownValue = (t: Token) => (t.resolution === 'broken' ? t.rawValue : t.value);

function tokenChanged(c: Comparison, id: string, theme: number): boolean {
  if (c.before.color(id, theme) || c.after.color(id, theme)) return changedIn(c, id, theme);
  const [was, now] = [c.before, c.after].map((side) => side.models[theme]?.tokens.get(id));
  if (!was || !now) return was !== now;
  return !sameValue(shownValue(was), shownValue(now));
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

export function changedOf(s: AppState): Changed {
  return kept([s.files, s.themes, s.themeModels, s.model, s.settings, s.baseline, s.pairEdits], () => {
    const tokens = new Map<string, Set<number>>();
    const pairs = new Set<string>();
    if (!hasChanges(s)) return { tokens, pairs, gone: [] };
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
  });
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
