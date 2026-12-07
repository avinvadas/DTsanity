import type { Fix, Issue } from '../model/types';
import { store, undoCommand, type Command } from '../state/app';
import { h, icon, plural, type Child } from './dom';

/**
 * Fix buttons that stay where they were clicked. Applying a fix re-checks the
 * files, so the issue it fixed goes and the view redraws without it; this
 * remembers each clicked button by a key naming its place, so the redrawn view
 * shows it again as "N fixes applied", with a check. Fixed issues are kept
 * too, so a list can show them in place, marked fixed.
 *
 * A record lasts while its change does, across views: undo it and the button
 * is back as it was.
 */
interface Applied {
  n: number;
  /** The change it made; undefined while it is being applied (the view redraws during it). */
  cmd?: unknown;
  /** When the ring started: once the fixes are applied and the views redrawn, so it is seen whole. */
  at?: number;
  issues: Issue[];
}

const done = new Map<string, Applied>();
/** How long the ring around the check takes: it fills, then empties, once. */
const RING_MS = 500;

const live = (r: Applied) => r.cmd === undefined || store.get().past.includes(r.cmd as never);

/** The record for a button's place, if its fixes are still applied. */
function record(key: string): Applied | undefined {
  const r = done.get(key);
  if (r && !live(r)) done.delete(key);
  return r && live(r) ? r : undefined;
}

/** Whether the button at `key` was clicked and its fixes are still applied. */
export const hasApplied = (key: string) => !!record(key);

/** The keys under `prefix` whose buttons were clicked and are still applied: to show beside what is left. */
export const appliedKeys = (prefix: string) => [...done.keys()].filter((k) => k.startsWith(prefix) && record(k));

/** An issue's identity across re-checks, which build new issue objects. */
export const issueKey = (i: Issue) => `${i.code}|${i.target ?? ''}|${i.fileId ?? ''}|${i.message}`;

/**
 * Issues fixed from buttons whose keys start with `scope`, that the fresh check
 * no longer finds (`current`): to show in place, marked fixed. Each says which
 * button fixed it.
 */
export function fixedIssues(scope: string, current: Issue[]): Map<Issue, string> {
  const now = new Set(current.map(issueKey));
  const out = new Map<Issue, string>();
  const seen = new Set<string>();
  for (const [key, r] of [...done]) {
    if (!key.startsWith(scope) || !record(key)) continue;
    for (const i of r.issues) {
      const id = issueKey(i);
      if (now.has(id) || seen.has(id)) continue;
      seen.add(id);
      out.set(i, key);
    }
  }
  return out;
}

const appliedLabel = (n: number) => `${plural(n, 'fix', 'fixes')} applied`;

/** The check, with the ring that fills and empties around it once, right after the click. */
function doneMark(at: number | undefined) {
  const ring = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  ring.setAttribute('viewBox', '0 0 24 24');
  ring.setAttribute('class', 'fix-ring');
  ring.setAttribute('aria-hidden', 'true');
  const c = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  for (const [k, v] of Object.entries({ cx: '12', cy: '12', r: '11', pathLength: '1' })) c.setAttribute(k, v);
  ring.append(c);
  const elapsed = at === undefined ? Infinity : Date.now() - at;
  // A redraw mid-animation picks it up where it was, rather than starting over or cutting it.
  if (elapsed < RING_MS) c.style.animationDelay = `-${elapsed}ms`;
  return h('span', { class: `fix-done${elapsed < RING_MS ? ' pop' : ''}` }, ring, icon('check'));
}

export interface FixButtonOptions {
  /** The fixes it applies now; with none and no record, there is no button. */
  fixes: Fix[];
  label: Child;
  class: string;
  tip?: string;
  /** The wrench before the label (the default), after it, or none. */
  wrench?: 'start' | 'end' | 'none';
  /**
   * Where Undo goes once the fixes are applied: after the button (the default, for a button aligned to
   * the start, so Undo trails it) or before it (for one aligned to the end, so Undo leads it).
   */
  undo?: 'after' | 'before';
  /** The issues these fixes are for, kept to show in place once fixed. */
  issues?: Issue[];
  /** Applies the fixes; returns how many were applied. */
  apply: (fixes: Fix[]) => number;
}

/**
 * A fix button at the place `key` names: "Apply…" with a wrench, or, once
 * clicked (and until undone), "N fixes applied" with a check, in the same place.
 */
export function fixButton(key: string, o: FixButtonOptions): HTMLElement | null {
  const r = record(key);
  if (r) {
    // Undo takes back this button's fixes only, whatever was changed since.
    const undo = h('button', { type: 'button', class: 'link fix-undo', 'data-tip': 'Take these fixes back', onclick: () => r.cmd && undoCommand(r.cmd as Command) }, 'Undo');
    const applied = h(
      'button',
      { type: 'button', class: `${o.class} fix-applied`, 'aria-disabled': 'true', 'data-tip': 'Applied' },
      h('span', { class: 'fix-label' }, appliedLabel(r.n)),
      doneMark(r.at),
    );
    return h('span', { class: 'fix-applied-group', 'data-fix-key': key }, o.undo === 'before' ? [undo, applied] : [applied, undo]);
  }
  if (!o.fixes.length) return null;
  const run = () => {
    const rec: Applied = { n: o.fixes.length, issues: o.issues ?? [] };
    const before = store.get().past.at(-1);
    done.set(key, rec);
    const n = o.apply(o.fixes);
    const after = store.get().past.at(-1);
    if (!n || after === before) {
      done.delete(key);
      return;
    }
    rec.cmd = after;
    rec.n = n;
    const marks = () => document.querySelectorAll(`[data-fix-key="${CSS.escape(key)}"]`);
    for (const el of marks()) {
      const label = el.querySelector('.fix-applied .fix-label');
      if (label) label.textContent = appliedLabel(n);
    }
    // The views redrew while the fixes were applied, and more work may follow the click (a section
    // opening): the ring starts a frame after the next, once the frame clock has caught up with that
    // work (the first frame after it counts the work's time as already played), so it is seen whole.
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        rec.at = Date.now();
        for (const el of marks()) el.querySelector('.fix-done')?.replaceWith(doneMark(rec.at));
      }),
    );
  };
  const label = h('span', { class: 'fix-label' }, o.label);
  return h(
    'button',
    { type: 'button', class: o.class, 'data-tip': o.tip, 'data-fix-key': key, onclick: run },
    o.wrench === 'none' ? label : o.wrench === 'end' ? [label, icon('tool')] : [icon('tool'), label],
  );
}

/**
 * Edits made from a field (a reference picked in a dropdown), by the field's place: the field shows
 * Undo beside it while its last edit stands. Pending while the edit is applied, since the view
 * redraws during it.
 */
const PENDING = Symbol('pending');
const edited = new Map<string, unknown>();

/** Run an edit made from the field at `key`, remembering it so the field offers Undo. */
export function trackEdit(key: string, run: () => void) {
  const before = store.get().past.at(-1);
  edited.set(key, PENDING);
  run();
  const after = store.get().past.at(-1);
  if (after === before) {
    edited.delete(key);
    for (const el of document.querySelectorAll(`[data-edit-key="${CSS.escape(key)}"]`)) el.remove();
  } else edited.set(key, after);
}

/** Undo for the field at `key`, while its last edit stands; null otherwise. */
export function editUndo(key: string): HTMLElement | null {
  const cmd = edited.get(key);
  if (cmd === undefined || (cmd !== PENDING && !store.get().past.includes(cmd as never))) {
    edited.delete(key);
    return null;
  }
  return h(
    'button',
    {
      type: 'button',
      class: 'link fix-undo',
      'data-edit-key': key,
      'data-tip': 'Take this change back',
      onclick: () => {
        const c = edited.get(key);
        if (c && c !== PENDING) undoCommand(c as Command);
      },
    },
    'Undo',
  );
}
