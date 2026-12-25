import { getIn, toJS, type JPath } from '../json/cst';
import type { Edit, Token } from '../model/types';
import { allModels, applyEdits, type AppState } from './app';
import { agentChanges, changedOf, writtenAs } from './changed';
import { agentState, originalState } from './compare';
import { createStore } from './store';

/**
 * A person going through an agent's changes (`dtsanity compare … --review`). Three versions meet: the original (the
 * baseline), the agent's (the files as loaded) and the person's (the files now). For each token whose own value the
 * agent changed, the person keeps it, puts the original back, or picks another value. A token that only follows one
 * that changed has no choice of its own: the choice is made where the value is written.
 */

/**
 * Whether an agent is there to hand back to: `waiting` for this page, `gone` when it stopped waiting (it takes the
 * review up again itself), `done` once handed back. `none` outside a review.
 */
export const agentLink = createStore<{ at: 'none' | 'waiting' | 'gone' | 'done' }>({ at: 'none' });

/** Whose value a token has now. */
export type Choice = 'agent' | 'original' | 'person';

const placeOf = (t: Token): JPath => [...t.keyPath, ...t.valuePath];
const tokenIn = (s: AppState, theme: number, id: string) => allModels(s)[theme]?.tokens.get(id);

/** The token to decide on for a change seen in `id`: itself, or the one it takes the change from. */
export function sourceOf(s: AppState, id: string, theme: number): string | undefined {
  const [was, agents] = [originalState(s), agentState(s)];
  const seen = new Set<string>();
  const find = (x: string): string | undefined => {
    if (seen.has(x)) return undefined;
    seen.add(x);
    const [o, a, n] = [was, agents, s].map((side) => tokenIn(side, theme, x));
    if (writtenAs(o) !== writtenAs(a) || writtenAs(a) !== writtenAs(n)) return x;
    for (const ref of [...(n?.refs ?? []), ...(n?.computedFrom ?? [])]) {
      const found = find(ref);
      if (found) return found;
    }
    return undefined;
  };
  return find(id);
}

export interface Decision {
  /** The token the choice is about. */
  id: string;
  choice: Choice;
  /** Whether the agent had changed it: else the change is the person's alone. */
  agents: boolean;
  /** It isn't in the original, so there is nothing to put back. */
  added: boolean;
  was?: Token;
  proposed?: Token;
}

export function decisionOn(s: AppState, id: string, theme: number): Decision {
  const [was, proposed, now] = [originalState(s), agentState(s), s].map((side) => tokenIn(side, theme, id));
  const agents = writtenAs(was) !== writtenAs(proposed);
  const choice = agents && writtenAs(now) === writtenAs(proposed) ? 'agent' : writtenAs(now) === writtenAs(was) ? 'original' : 'person';
  return { id, choice, agents, added: !was, was, proposed };
}

/** The edits that give a token, in a theme, what it has in the original or in the agent's version. */
function editsTo(s: AppState, side: AppState, id: string, theme: number): Edit[] {
  const [to, now] = [tokenIn(side, theme, id), tokenIn(s, theme, id)];
  const places = new Map<string, { fileId: string; path: JPath }>();
  for (const t of [to, now]) {
    if (!t) continue;
    // A modifier sits beside the value: then the whole token goes back.
    const path = JSON.stringify(to?.modifier) === JSON.stringify(now?.modifier) ? placeOf(t) : t.keyPath;
    places.set(JSON.stringify([t.fileId, path]), { fileId: t.fileId, path });
  }
  return [...places.values()].flatMap(({ fileId, path }): Edit[] => {
    const theirs = side.files.find((f) => f.id === fileId);
    const mine = s.files.find((f) => f.id === fileId);
    if (!theirs || !mine) return [];
    const node = getIn(theirs.doc.root, path);
    const current = getIn(mine.doc.root, path);
    if (node) {
      const value = toJS(node);
      return current && JSON.stringify(toJS(current)) === JSON.stringify(value) ? [] : [{ fileId, path, value }];
    }
    if (!current) return [];
    // What was only made to hold this value goes with it.
    let gone = path;
    while (gone.length > 1) {
      const up = gone.slice(0, -1);
      const holder = getIn(mine.doc.root, up);
      if (getIn(theirs.doc.root, up) || !holder || Object.keys(toJS(holder) as object).length > 1) break;
      gone = up;
    }
    return [{ fileId, path: gone, delete: true }];
  });
}

/** Give a token, in a theme, the agent's value or the original one. Themes that read the same value change with it. */
export function choose(s: AppState, id: string, theme: number, to: 'agent' | 'original') {
  const edits = editsTo(s, to === 'agent' ? agentState(s) : originalState(s), id, theme);
  if (edits.length) applyEdits(to === 'agent' ? `Keep the agent's ${id}` : `Put back ${id}`, edits);
}

/** How many tokens the agent changed the value of, and what became of them; and how many the person changed besides. */
export function reviewCounts(s: AppState): { changed: number; kept: number; back: number; partly: number; adjusted: number; own: number } {
  const states = new Map<string, Decision[]>();
  const ids = new Map([...changedOf(s).tokens, ...agentChanges(s).tokens]);
  for (const id of ids.keys()) {
    allModels(s).forEach((_, t) => {
      const d = decisionOn(s, id, t);
      if (d.agents || d.choice === 'person') states.set(id, [...(states.get(id) ?? []), d]);
    });
  }
  const n = { changed: 0, kept: 0, back: 0, partly: 0, adjusted: 0, own: 0 };
  for (const list of states.values()) {
    // Where the agent hadn't changed it, it is the person's own change, beside what became of the agent's.
    if (list.some((d) => !d.agents)) n.own++;
    const agents = list.filter((d) => d.agents);
    if (!agents.length) continue;
    n.changed++;
    if (agents.every((d) => d.choice === 'agent')) n.kept++;
    else if (agents.every((d) => d.choice === 'original')) n.back++;
    else if (agents.every((d) => d.choice !== 'person')) n.partly++;
    else n.adjusted++;
  }
  return n;
}
