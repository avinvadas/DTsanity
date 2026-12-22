import type { ColorInfo } from '../color/format';
import { isUnchanged } from '../io/export';
import { parseJson } from '../json/cst';
import type { Model, SourceFile } from '../model/types';
import { pageBackground, tokenColor, type Pair } from '../semantic/pairs';
import { allModels, checked, modelFor, type AppState } from './app';
import { keep } from './keep';
import { pairsOf } from './pairs';

/**
 * Before and after: the files as first loaded against the files now, for the
 * preview that shows how the change looks. Read only; nothing here edits.
 */

/** Whether anything in the loaded files changed since they were loaded. */
export const hasChanges = (s: AppState): boolean => s.files.some((f) => !isUnchanged(f));

/** A file as it was first loaded (or converted, for an older format). */
function original(f: SourceFile): SourceFile {
  if (isUnchanged(f)) return f;
  try {
    return { ...f, doc: parseJson(f.baseText, { json5: f.syntax === 'json5' }).doc };
  } catch {
    return f;
  }
}

const kept = keep<ReturnType<typeof checked>>(1);
const keptModel = keep<Model>(1);
const keptSettings = keep<AppState['settings']>(1);

/**
 * The app state as it was when the files were loaded: the same themes, settings and choices, over the original files.
 * One setting differs: older ways of writing a value are always read. A fix may be what converted them, and the
 * original has to show the colors that were there, not that they were written in a form the checks leave out.
 */
export function originalState(now: AppState): AppState {
  const s = now.settings.acceptLegacy ? now : { ...now, settings: keptSettings([now.settings], () => ({ ...now.settings, acceptLegacy: true })) };
  const was = kept([s.files, s.themes, s.settings], () => checked(s, s.files.map(original)));
  const model = was.themeModels.length ? keptModel([was, s.activeTheme], () => modelFor(was.themeModels, s.activeTheme)) : was.model;
  return { ...s, ...was, model };
}

export interface Side {
  /** One model per theme (or the one model without themes). */
  models: Model[];
  /** Each token's color, per theme. */
  color: (id: string, theme: number) => ColorInfo | undefined;
  pairs: Pair[];
  /** The page background per theme: what everything is drawn on. */
  page: (theme: number) => ColorInfo | undefined;
  /** Every color token. */
  colorIds: string[];
}

function sideOf(s: AppState): Side {
  const models = allModels(s);
  const { rows, colorIds } = pairsOf(s);
  const page = pageBackground(colorIds);
  const color = (id: string, t: number) => {
    const m = models[t];
    return m ? tokenColor(m.tokens.get(id), m.settings.acceptLegacy) : undefined;
  };
  return { models, color, pairs: rows.map((r) => r.pair), page: (t) => (page ? color(page, t) : undefined), colorIds };
}

export interface Comparison {
  before: Side;
  after: Side;
  /** Theme names, in order; one unnamed entry without themes. */
  themes: string[];
  /** Every pair shown on either side, once: the ones now first, then any the change took away. */
  pairs: Pair[];
}

export function compare(s: AppState): Comparison {
  const before = sideOf(originalState(s));
  const after = sideOf(s);
  const ids = new Set(after.pairs.map((p) => p.id));
  return {
    before,
    after,
    themes: s.themeModels.length ? s.themeModels.map((m) => m.theme.name) : [''],
    pairs: [...after.pairs, ...before.pairs.filter((p) => !ids.has(p.id))],
  };
}

const same = (a: ColorInfo | undefined, b: ColorInfo | undefined) =>
  a === b || (!!a && !!b && (['l', 'c', 'h', 'alpha'] as const).every((k) => Object.is(a.oklch[k], b.oklch[k])));

/** Whether a token shows a different color in a theme than it did. */
export const changedIn = (c: Comparison, id: string, theme: number) => !same(c.before.color(id, theme), c.after.color(id, theme));

/** The colors that changed, per token and theme, for the list beside the preview: every color token, in the specimen or not. */
export function changes(c: Comparison): { id: string; theme: number; before?: ColorInfo; after?: ColorInfo }[] {
  const ids = [...new Set([...c.after.colorIds, ...c.before.colorIds])];
  return ids.flatMap((id) => c.themes.flatMap((_, t) => (changedIn(c, id, t) ? [{ id, theme: t, before: c.before.color(id, t), after: c.after.color(id, t) }] : [])));
}
