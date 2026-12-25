import { hasFormulas } from '../color/computed';
import { hasModifiers } from '../color/modify';
import { colorInfo, formatColor, type ColorInfo } from '../color/format';
import { exportText, isUnchanged } from '../io/export';
import { sameText } from '../io/comparison';
import { isLoadError, parseSource } from '../io/load';
import { parseJson } from '../json/cst';
import type { Model, Settings, SourceFile } from '../model/types';
import { pageBackground, tokenColor, type Pair } from '../semantic/pairs';
import { detectThemes, type Theme } from '../themes/detect';
import { allModels, checked, modelFor, type AppState, type Baseline } from './app';
import { keep } from './keep';
import { pairsOf } from './pairs';

/**
 * Before and after: the files as first loaded against the files now, for the
 * preview that shows how the change looks. Or against another version of the
 * set (a commit, a folder) when there is one: see `dtsanity compare`. Read only;
 * nothing here edits.
 */

/** Another version of the set to compare with, from its files' texts. Older formats are read whatever the settings: see originalState. */
export function baselineOf(label: string, before: readonly { name: string; text: string }[], settings: Settings): Baseline {
  const files = before.map((f) => parseSource({ ...f, origin: 'file' }, { ...settings, acceptLegacy: true })).filter((r): r is SourceFile => !isLoadError(r));
  return { label, files };
}

const keptDiffers = keep<boolean>(1);
/** Whether the files differ from what they are compared with: as they were loaded, or the baseline. */
export function hasChanges(s: AppState): boolean {
  const { baseline, files } = s;
  // Everything put back is still a review: what the agent changed stays on screen, to change one's mind about.
  if (baseline?.review) return true;
  if (!baseline) return files.some((f) => !isUnchanged(f));
  return keptDiffers([files, baseline], () => {
    const was = new Map(baseline.files.map((f) => [f.name, f]));
    return files.length !== was.size || files.some((f) => !was.has(f.name) || !(isUnchanged(f) && sameText(f.text, was.get(f.name)!.text)) && exportText(f) !== was.get(f.name)!.baseText);
  });
}

/** The baseline's files under the ids of the files of the same name now, and which of them each theme now reads. */
function fromBaseline(s: AppState, baseline: Baseline): { files: SourceFile[]; themes: Theme[] } {
  const ids = new Map(s.files.map((f) => [f.name, f.id]));
  const files = baseline.files.map((f) => ({ ...f, id: ids.get(f.name) ?? f.id }));
  // A theme read then what it read then, files gone since included; one that is new, or edited here, reads what it does now.
  const was = new Map(s.themesCustomized ? [] : detectThemes(files, s.settings).map((t) => [t.name, t]));
  return { files, themes: s.themes.map((t) => ({ ...(was.get(t.name) ?? t), id: t.id })) };
}

/** A file as it was first loaded (or converted, for an older format). */
function original(f: SourceFile): SourceFile {
  if (isUnchanged(f)) return f;
  try {
    return { ...f, doc: parseJson(f.baseText, { json5: f.syntax === 'json5' }).doc };
  } catch {
    return f;
  }
}

/** The files a change started from: the baseline's, or these as they were loaded. */
export const filesBefore = (s: AppState): SourceFile[] => s.baseline?.files ?? s.files.map(original);

const kept = keep<ReturnType<typeof checked>>(1);
const keptModel = keep<Model>(1);
const keptSettings = keep<AppState['settings']>(1);

/**
 * The app state as it was when the files were loaded: the same themes, settings and choices, over the original files.
 * One setting differs: older ways of writing a value, formulas over other tokens included, are always read. A fix may be what converted them, and the original has to show the colors that were
 * there, not that they were written in a form the checks leave out.
 */
export function originalState(now: AppState): AppState {
  const s = now.settings.acceptLegacy ? now : { ...now, settings: keptSettings([now.settings], () => ({ ...now.settings, acceptLegacy: true })) };
  const was = kept([s.files, s.themes, s.settings, s.baseline], () => {
    if (!s.baseline) return checked(s, s.files.map(original));
    const { files, themes } = fromBaseline(s, s.baseline);
    return checked(s, files, themes);
  });
  const model = was.themeModels.length ? keptModel([was, s.activeTheme], () => modelFor(was.themeModels, s.activeTheme)) : was.model;
  return { ...s, ...was, model };
}

const keptAgent = keep<ReturnType<typeof checked>>(1);
/** In a review, the state as the agent left it: the files as loaded, with nothing the person did since. */
export function agentState(s: AppState): AppState {
  return { ...s, ...keptAgent([s.baseline, s.themes, s.settings, s.files.length], () => checked(s, s.files.map(original))) };
}

const keptNow = keep<ReturnType<typeof checked>>(1);
const nowSettings = keep<AppState['settings']>(1);
/** The files now, with formulas calculated as in the original: one that nobody touched is no change. */
function readableNow(s: AppState): AppState {
  if (s.settings.acceptLegacy || !s.files.some((f) => hasFormulas(f.text) || hasModifiers(f.text))) return s;
  const settings = nowSettings([s.settings], () => ({ ...s.settings, acceptLegacy: true }));
  return { ...s, settings, ...keptNow([s.files, s.themes, settings], () => checked({ ...s, settings }, s.files)) };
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
  const after = sideOf(readableNow(s));
  const ids = new Set(after.pairs.map((p) => p.id));
  return {
    before,
    after,
    themes: s.themeModels.length ? s.themeModels.map((m) => m.theme.name) : [''],
    pairs: [...after.pairs, ...before.pairs.filter((p) => !ids.has(p.id))],
  };
}

/**
 * The same color to look at. One written another way, or calculated, comes out a hair off: by a few decimals,
 * or by less than a step of 8-bit color where it was rounded to hex, so both still have the same hex.
 */
export const sameColor = (a: ColorInfo | undefined, b: ColorInfo | undefined) => {
  if (a === b || !a || !b) return a === b;
  if (Math.abs(a.oklch.alpha - b.oklch.alpha) >= 0.002) return false;
  // A gray has no hue, which counts as none of its chroma.
  const [x, y] = [a, b].map(({ oklch: { l, c, h } }) => [l, ...(Number.isNaN(h) ? [0, 0] : [c * Math.cos((h * Math.PI) / 180), c * Math.sin((h * Math.PI) / 180)])]) as [number[], number[]];
  const apart = Math.hypot(...x.map((v, i) => v - y[i]!));
  return apart < 0.0005 || (apart < 0.02 && a.inSrgb && b.inSrgb && formatColor(a, 'hex').text === formatColor(b, 'hex').text);
};

/** Whether a token shows a different color in a theme than it did. */
export const changedIn = (c: Comparison, id: string, theme: number) => !sameColor(c.before.color(id, theme), c.after.color(id, theme));

/**
 * How many tokens changed: those that show one color before and another now, and those with a color in
 * one version only (added, removed, or written in a way that can be read in just one of them).
 */
export function changeCounts(list: ReturnType<typeof changes>): { different: number; oneSided: number } {
  const different = new Set(list.filter((x) => x.before && x.after).map((x) => x.id));
  return { different: different.size, oneSided: new Set(list.map((x) => x.id).filter((id) => !different.has(id))).size };
}

/**
 * Colors a change that should keep them all has lost or altered: a token that showed a color and now shows another, or
 * none. A renamed token keeps its color under the new name; one that couldn't be read before has nothing to lose.
 */
export function colorsBroken(c: Comparison): { id: string; theme: number; before: ColorInfo; after?: ColorInfo; /** A color within the token's value, as a shadow's. */ within?: true }[] {
  const had = c.themes.map((_, t) => c.before.models[t]?.tokens);
  const own = changes(c).flatMap(({ id, theme, before, after }) => {
    if (!before) return [];
    const renamed = !after && !c.after.models[theme]?.tokens.has(id) && c.after.colorIds.some((x) => !had[theme]?.has(x) && sameColor(before, c.after.color(x, theme)));
    return renamed ? [] : [{ id, theme, before, after }];
  });
  const within = c.themes.flatMap((_, theme) => {
    const now = c.after.models[theme]?.tokens;
    let added: ColorInfo[][] | undefined;
    return [...(had[theme] ?? [])].flatMap(([id, t]) => {
      if (c.before.color(id, theme)) return [];
      const was = colorsWithin(t.value);
      const lost = was.length ? firstMissing(was, colorsWithin(now?.get(id)?.value)) : -1;
      if (lost < 0) return [];
      if (!now?.has(id)) {
        added ??= [...(now ?? [])].filter(([x]) => !had[theme]!.has(x)).map(([, x]) => colorsWithin(x.value));
        if (added.some((list) => firstMissing(was, list) < 0)) return [];
      }
      const list = colorsWithin(now?.get(id)?.value);
      return [{ id, theme, before: was[lost]!, after: list.length === was.length ? list[lost] : undefined, within: true as const }];
    });
  });
  return [...own, ...within];
}

/** Which of these colors is the first that the other list doesn't have, in the same order; -1 when it has them all. */
function firstMissing(was: ColorInfo[], now: ColorInfo[]): number {
  let at = 0;
  return was.findIndex((x) => {
    while (at < now.length && !sameColor(x, now[at])) at++;
    return at++ >= now.length;
  });
}

const COLOR_IN_TEXT = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\((?:[^()]|\([^()]*\))*\)|(?<![\w-])[a-z]{3,}(?![\w(-])/gi;
const readTexts = new Map<string, ColorInfo[]>();
/** Every color in a value that holds more than a color, in order: a shadow, a gradient or a border, as parts or as one text. */
export function colorsWithin(v: unknown): ColorInfo[] {
  if (typeof v === 'string') {
    // A word is a color's name only in a value with a measure in it, or in a gradient: a font can be called Tan.
    if (!/[#(]|\d/.test(v)) return [];
    let found = readTexts.get(v);
    if (!found) readTexts.set(v, (found = (v.match(COLOR_IN_TEXT) ?? []).flatMap((x) => colorInfo(x, true) ?? [])));
    return found;
  }
  if (!v || typeof v !== 'object') return [];
  if ('colorSpace' in v) return [colorInfo(v)].filter((x) => !!x);
  return Object.values(v).flatMap(colorsWithin);
}

/** The colors that changed, per token and theme, for the list beside the preview: every color token, in the specimen or not. */
export function changes(c: Comparison): { id: string; theme: number; before?: ColorInfo; after?: ColorInfo }[] {
  const ids = [...new Set([...c.after.colorIds, ...c.before.colorIds])];
  return ids.flatMap((id) => c.themes.flatMap((_, t) => (changedIn(c, id, t) ? [{ id, theme: t, before: c.before.color(id, t), after: c.after.color(id, t) }] : [])));
}

/** Tokens the original has, whose color can be read now but not in the original: their places there stay empty. */
export function unreadBefore(c: Comparison): number {
  return new Set(changes(c).filter((x) => !x.before && c.before.models[x.theme]?.tokens.has(x.id)).map((x) => x.id)).size;
}
