import { buildModel } from '../model/build';
import { tokenModes } from '../model/modes';
import type { Token } from '../model/types';
import type { AppState } from './app';
import { sameToken, writtenAs } from './changed';
import { filesBefore, hasChanges } from './compare';
import { keep } from './keep';

/**
 * Changes no theme on screen shows. A set's themes can come from its files' names while its tokens also hold values
 * for others (a color-blind variant written only inside the tokens): those are neither drawn nor checked, so a
 * change to one is said in words. Otherwise a person would approve what they were never shown.
 */
export interface Unseen {
  /** The names, as the tokens write them, in the order met. */
  themes: string[];
  /** The tokens with another value in one of them. */
  tokens: string[];
}

const kept = keep<Unseen>(1);

export const unseenChanges = (s: AppState): Unseen => kept([s.files, s.themes, s.settings, s.baseline], () => find(s));

function find(s: AppState): Unseen {
  if (!hasChanges(s)) return { themes: [], tokens: [] };
  const shown = new Set(s.themes.flatMap((t) => [t.scope.mode, ...(t.scope.modeFallback ?? [])]).flatMap((m) => (m ? [m.toLowerCase()] : [])));
  // Older formats are read on both sides, as the comparison reads them.
  const settings = { ...s.settings, acceptLegacy: true };
  const sides = [filesBefore(s), s.files];
  const [was, now] = sides.map((files) => buildModel(files, settings).tokens);
  const entries = (t: Token) => tokenModes(t, true)?.values ?? {};
  // First by the text alone: only what is written differently is worth reading in full.
  const rewritten = new Map<string, string[]>();
  for (const [id, t] of now!) {
    const old = was!.get(id);
    // A token in one version only is listed as such already.
    if (!old) continue;
    const [a, b] = [entries(old), entries(t)];
    for (const m of new Set([...Object.keys(a), ...Object.keys(b)]))
      if (!shown.has(m.toLowerCase()) && JSON.stringify(a[m]) !== JSON.stringify(b[m])) rewritten.set(m, [...(rewritten.get(m) ?? []), id]);
  }
  const themes: string[] = [];
  const tokens = new Set<string>();
  for (const [mode, ids] of rewritten) {
    const [before, after] = sides.map((files) => buildModel(files, settings, { mode }).tokens);
    const differ = ids.filter((id) => {
      const [a, b] = [before!.get(id), after!.get(id)];
      if (!a || !b) return a !== b;
      return (a.aliasOf && b.aliasOf && writtenAs(a) !== writtenAs(b)) || !sameToken(a, b);
    });
    if (differ.length) themes.push(mode);
    for (const id of differ) tokens.add(id);
  }
  return { themes, tokens: [...tokens] };
}
