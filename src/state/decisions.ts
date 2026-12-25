import { colorInfo, formatColor } from '../color/format';
import type { Settings, SourceFile, Token } from '../model/types';
import { isLoadError, parseSource } from '../io/load';
import { detectThemes } from '../themes/detect';
import { allModels, checked, store, type AppState } from './app';
import { changedOf, sameToken, shownValue, writtenAs } from './changed';
import { baselineOf } from './compare';

/**
 * What a person did with an agent's changes, worked out from the three versions of the files (the original, the
 * agent's and theirs), not from what was clicked: so the list the agent reads back to them is complete and true.
 */

type Text = { name: string; text: string };

export interface HumanChange {
  id: string;
  /** Put back to the original, changed further than the agent had, or changed where the agent hadn't. */
  kind: 'back' | 'adjusted' | 'own';
  /** What the agent had, and what it is now, in words. */
  was: string;
  now: string;
  /** Empty when it is so in every theme. */
  themes: string[];
}

export interface HumanChanges {
  /** Tokens the agent gave another value, as written: how many, and how many of them the person left alone. */
  proposed: number;
  kept: number;
  list: HumanChange[];
  /** Tokens that only follow the ones listed. */
  followers: number;
  /** Files edited with no token coming out different. */
  rewritten: string[];
}

const describe = (t: Token | undefined): string => {
  if (!t) return 'not there';
  const v = shownValue(t);
  const color = v && (typeof v === 'object' || typeof v === 'string') ? colorInfo(v, true) : undefined;
  const alpha = color && color.oklch.alpha < 1 ? ` at ${Math.round(color.oklch.alpha * 100)}%` : '';
  const text = color ? `${formatColor(color, 'hex').text.slice(0, 7)}${alpha}` : isMeasure(v) ? `${v.value}${v.unit}` : typeof v === 'string' ? v : (JSON.stringify(v) ?? 'no value');
  const short = text.length > 120 ? `${text.slice(0, 119)}…` : text;
  return t.aliasOf ? `${short} (${t.aliasOf})` : short;
};
const isMeasure = (v: unknown): v is { value: number; unit: string } => !!v && typeof v === 'object' && 'unit' in v && 'value' in v;

/** `after` checked on its own, compared with `before`. */
function stateOf(before: readonly Text[], after: readonly Text[], settings: Settings): AppState {
  const files = after.map((f) => parseSource({ ...f, origin: 'file' }, settings)).filter((r): r is SourceFile => !isLoadError(r));
  const themes = detectThemes(files, settings);
  const s: AppState = { ...store.get(), settings, files, themes, themesCustomized: false, baseline: baselineOf('before', before, settings) };
  return { ...s, ...checked(s, files, themes) };
}

export function humanChanges(original: readonly Text[], agents: readonly Text[], theirs: readonly Text[], settings: Settings): HumanChanges {
  const [first, last, byThem] = [stateOf(original, original, settings), stateOf(original, theirs, settings), stateOf(agents, theirs, settings)];
  const proposal = stateOf(original, agents, settings);
  const proposedChanges = changedOf(proposal).tokens;
  const theirChanges = changedOf(byThem).tokens;
  const names = (s: AppState) => (s.themes.length ? s.themes.map((t) => t.name) : ['']);
  // By the theme's name: each version finds its own themes.
  const token = (s: AppState, id: string, theme: string) => allModels(s)[names(s).indexOf(theme)]?.tokens.get(id);
  const all = names(last);

  const list: HumanChange[] = [];
  const followers = new Set<string>();
  for (const [id, at] of theirChanges) {
    const groups = new Map<string, HumanChange>();
    let own = false;
    for (const i of at) {
      const theme = names(byThem)[i] ?? '';
      const [o, a, n] = [first, proposal, last].map((s) => token(s, id, theme));
      if (writtenAs(a) === writtenAs(n)) continue;
      own = true;
      const back = o && n ? sameToken(o, n) : o === n;
      const touched = o && a ? !sameToken(o, a) : o !== a;
      const x: HumanChange = { id, kind: back ? 'back' : touched ? 'adjusted' : 'own', was: describe(a), now: describe(n), themes: [] };
      const key = `${x.kind}|${x.was}|${x.now}`;
      if (!groups.has(key)) groups.set(key, x);
      groups.get(key)!.themes.push(theme);
    }
    if (!own) followers.add(id);
    for (const g of groups.values()) list.push(g.themes.length === all.length ? { ...g, themes: [] } : g);
  }
  // Kept where the agent changed it, whatever the person did with it in other themes.
  const proposed = [...proposedChanges].flatMap(([id, at]) => {
    const own = [...at].map((i) => names(proposal)[i] ?? '').filter((theme) => writtenAs(token(first, id, theme)) !== writtenAs(token(proposal, id, theme)));
    return own.length ? [{ id, kept: own.every((theme) => writtenAs(token(proposal, id, theme)) === writtenAs(token(last, id, theme))) }] : [];
  });
  const before = new Map(agents.map((f) => [f.name, f.text]));
  const edited = theirs.filter((f) => before.get(f.name) !== f.text).map((f) => f.name);
  return { proposed: proposed.length, kept: proposed.filter((x) => x.kept).length, list, followers: followers.size, rewritten: theirChanges.size ? [] : edited };
}
