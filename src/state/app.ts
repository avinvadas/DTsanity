import type { EndId } from '../contrast/analyze';
import type { EndChoice } from '../contrast/ends';
import { isUnchanged } from '../io/export';
import { isLoadError, parseSource } from '../io/load';
import { deleteIn, parseJson, renameIn, setIn, type JDoc } from '../json/cst';
import { makeIssue } from '../model/build';
import { isMetaFile, isResolverFile } from '../model/format';
import type { Edit, Fix, Issue, Model, Settings, SourceFile } from '../model/types';
import { detectThemes, type Theme } from '../themes/detect';
import { NO_PAIR_EDITS, type ContrastLevel, type PairEdits, type PairKind, pairId } from '../semantic/pairs';
import { mergeModels, orphanIssues, type ThemeModel } from '../themes/merge';
import { acceptsLegacy, cleanPolicy, issuesWithPolicy, withLegacy, type Level } from '../policy/rules';
import { analyze } from '../validate';
import { fixedColorIssues } from '../validate/fixed';
import { listedPairIssues } from '../validate/listed';
import { loadSettings, saveSettings } from './settings';
import { createStore, type Store } from './store';

export type { Edit } from '../model/types';

/** A user-visible problem loading a source (parse error, network error). */
export interface LoadError {
  name: string;
  message: string;
  line?: number;
  col?: number;
  /** A few lines of source around the error, for parse errors. */
  excerpt?: string;
  /** Not a token file (a CSS module, a script): set aside with a note, not an error. */
  skipped?: boolean;
}

/** A file set aside at loading, with why. */
export interface SetAside {
  name: string;
  why: string;
}

/** Close the note about files set aside; the Files view still lists them. */
export function dismissSetAside() {
  store.set({ setAsideNote: 0 });
}

/** One undoable step: the documents it changed, before and after. */
export interface Command {
  label: string;
  changes: { fileId: string; before: JDoc; after: JDoc }[];
  /** The edits it made, in order: replayed when an earlier step is taken back (`undoCommand`). */
  edits: Edit[];
}

export interface AppState {
  settings: Settings;
  /**
   * Palettes the user explicitly included (true) or excluded (false), by group id.
   * Kept in memory only: group names are token data and never go to storage.
   */
  paletteOverrides: Readonly<Record<string, boolean>>;
  /** Chosen light/dark contrast ends (token ids, "white" or "black"). In memory only, like the overrides. */
  contrastEnds: Readonly<EndChoice>;
  /**
   * The pinned step per palette id (a list of one, or empty for none), shared
   * by the grid and the curve editor. Absent: the palette's default anchor is
   * pinned. In memory only.
   */
  pins: Readonly<Record<string, readonly string[]>>;
  /** The user's changes to the foreground/background pairs found by name. In memory only. */
  pairEdits: PairEdits;
  files: SourceFile[];
  /** The version the files are compared with, when it isn't the files as loaded: a commit or another folder, from `dtsanity compare`. */
  baseline: Baseline | null;
  /**
   * Themes (light/dark, brands…). Detected from the files until the user edits
   * them. Kept in memory only: theme and file names are token data.
   */
  themes: Theme[];
  themesCustomized: boolean;
  /** A theme id, or ALL_THEMES. */
  activeTheme: string;
  /** One model per theme; empty when there are no themes. */
  themeModels: ThemeModel[];
  /** The model for the active theme (all themes merged for ALL_THEMES; the whole file set without themes). */
  model: Model;
  loadErrors: LoadError[];
  /** Files from the last load set aside unread, and why: not a token file type, or JSON with no tokens in it. Not findings. */
  setAside: SetAside[];
  /** How many files the last load set aside (the last ones in setAside), for the note shown until closed or the next load. */
  setAsideNote: number;
  busy: boolean;
  past: Command[];
  future: Command[];
}

/** An earlier version of the whole set, and what it is, in words. */
export interface Baseline {
  label: string;
  files: SourceFile[];
  /** The files as loaded are an agent's proposal, and a person is going through it: see review.ts. */
  review?: true;
}

/** Prepare a file again from its original text under new settings (legacy conversion on or off). */
function reprepare(f: SourceFile, settings: Settings): SourceFile {
  const { name, text, origin, url, handle, blob } = f;
  const r = parseSource({ name, text, origin, ...(url ? { url } : {}), ...(handle ? { handle } : {}), ...(blob ? { blob } : {}) }, settings);
  return isLoadError(r) ? f : { ...r, id: f.id };
}

export const ALL_THEMES = 'all';

const initial = (settings: Settings): AppState => ({
  settings,
  paletteOverrides: {},
  contrastEnds: {},
  pins: {},
  pairEdits: NO_PAIR_EDITS,
  files: [],
  baseline: null,
  themes: [],
  themesCustomized: false,
  activeTheme: ALL_THEMES,
  themeModels: [],
  model: analyze([], settings),
  loadErrors: [],
  setAside: [],
  setAsideNote: 0,
  busy: false,
  past: [],
  future: [],
});

const live = createStore<AppState>(initial(loadSettings()));
/** The state `reading` puts in place of the live one. */
let shown: AppState | undefined;
export const store: Store<AppState> = { ...live, get: () => shown ?? live.get() };

/** Run `fn` with `store.get()` giving `s` instead: how a view draws the files as first loaded. Nothing in `fn` may wait or write. */
export function reading<T>(s: AppState, fn: () => T): T {
  const outer = shown;
  shown = s;
  try {
    return fn();
  } finally {
    shown = outer;
  }
}

/** Whether another state than the page's own is being read: the original, drawn beside it. */
export const readsAnother = (): boolean => shown !== undefined;

type Derived = Pick<AppState, 'files' | 'themes' | 'themesCustomized' | 'activeTheme' | 'themeModels' | 'model'>;

/**
 * Recompute themes and models for `files`. Until the user edits themes they
 * are re-detected; edited themes only lose files that are gone.
 */
function derive(s: AppState, files: SourceFile[], settings: Settings, edited?: Theme[]): Derived {
  const customized = edited !== undefined || s.themesCustomized;
  const ids = new Set(files.map((f) => f.id));
  const themes = !customized
    ? detectThemes(files, settings)
    : (edited ?? s.themes).map((t) => ({ ...t, fileIds: t.fileIds.filter((id) => ids.has(id)) }));
  if (themes.length === 0) {
    return { files, themes, themesCustomized: customized, activeTheme: ALL_THEMES, themeModels: [], model: withListed([analyze(files, settings)], settings)[0]! };
  }
  const orphans = files.filter((f) => !isMetaFile(f) && !themes.some((t) => t.fileIds.includes(f.id)));
  const resolver = files.find((f) => isResolverFile(f));
  const themeModels = themes.map((theme) => {
    // In the theme's own order: a resolver lists files so later ones override earlier ones.
    const read = theme.fileIds.map((id) => files.find((f) => f.id === id)).filter((f): f is SourceFile => !!f);
    const model = analyze(read, settings, theme.scope);
    model.issues.push(...issuesWithPolicy([...orphanIssues(orphans), ...missingIssues(theme, resolver)], settings.policy));
    return { theme, model };
  });
  withListed(themeModels.map((m) => m.model), settings);
  const activeTheme = themes.some((t) => t.id === s.activeTheme) ? s.activeTheme : ALL_THEMES;
  return { files, themes, themesCustomized: customized, activeTheme, themeModels, model: activeModel(themeModels, activeTheme) };
}

/** What the settings list by name or color is looked for across every theme at once, so what is missing is said of each. */
function withListed(models: Model[], settings: Settings): Model[] {
  const issues = issuesWithPolicy([...fixedColorIssues(models, settings), ...listedPairIssues(models, settings)], settings.policy);
  for (const m of models) m.issues.push(...issues);
  return models;
}

/** What a theme's source names but isn't loaded: reported on the resolver file. */
function missingIssues(theme: Theme, resolver: SourceFile | undefined): Issue[] {
  return (theme.missing ?? []).map((m) =>
    makeIssue('warning', 'format', 'resolver-missing', m.startsWith('a source') ? `Names ${m}, which DTsanity doesn't read yet; its tokens aren't checked.` : `Names “${m}”, which isn't loaded; load it (or the folder that holds it) to check the theme fully.`, { fileId: resolver?.id }),
  );
}

function activeModel(themeModels: ThemeModel[], active: string): Model {
  return themeModels.find((m) => m.theme.id === active)?.model ?? mergeModels(themeModels);
}

/** `files` checked under the state's own themes and settings, without loading them. */
export const checked = (s: AppState, files: SourceFile[], themes: Theme[] = s.themes): Pick<AppState, 'files' | 'themeModels' | 'model'> => {
  const { themeModels, model } = derive(s, files, s.settings, themes);
  return { files, themeModels, model };
};

/** The model shown for a theme id, or for all themes merged. */
export const modelFor = activeModel;

/** Every model in play: one per theme, or the single model without themes. */
export const allModels = (s: AppState): Model[] => (s.themeModels.length ? s.themeModels.map((m) => m.model) : [s.model]);

/** Add or replace (by name) loaded files. Loading is not an undoable edit. */
export function addFiles(added: SourceFile[], errors: LoadError[] = [], setAside: SetAside[] = []) {
  store.set((s) => {
    const names = new Set(added.map((f) => f.name));
    const replaced = new Set(s.files.filter((f) => names.has(f.name)).map((f) => f.id));
    const files = [...s.files.filter((f) => !replaced.has(f.id)), ...added];
    // Edited themes: a reloaded file keeps its place; a new file joins every theme.
    let edited: Theme[] | undefined;
    if (s.themesCustomized) {
      const newId = new Map(added.map((f) => [f.name, f.id]));
      const successor = new Map(s.files.filter((f) => replaced.has(f.id)).map((f) => [f.id, newId.get(f.name)!]));
      const reloaded = new Set(successor.values());
      const fresh = added.filter((f) => !reloaded.has(f.id)).map((f) => f.id);
      edited = s.themes.map((t) => ({ ...t, fileIds: [...t.fileIds.map((id) => successor.get(id) ?? id), ...fresh] }));
    }
    // Files set aside by every load so far, but not ones since loaded as token files; the note is for this load's only.
    const fresh = new Set([...setAside.map((x) => x.name), ...added.map((f) => f.name)]);
    const aside = [...s.setAside.filter((x) => !fresh.has(x.name)), ...setAside];
    return { ...derive(s, files, s.settings, edited), loadErrors: errors, setAside: aside, setAsideNote: setAside.length, ...dropHistory(s, replaced) };
  });
}

/**
 * Back to the files as read again, with nothing of what was changed in the
 * tool: no file edits or their history, pair changes, theme edits, palette
 * choices, pinned steps or contrast ends. Settings stay: they are preferences,
 * not changes to this set. Files that couldn't be read again (`errors`) stay as they are.
 */
export function revertAll(updated: SourceFile[], errors: LoadError[] = []) {
  store.set((s) => {
    const byId = new Map(updated.map((f) => [f.id, f]));
    const files = s.files.map((f) => byId.get(f.id) ?? f);
    const base: AppState = { ...s, themesCustomized: false, pairEdits: NO_PAIR_EDITS, pins: {}, paletteOverrides: {}, contrastEnds: {} };
    return { ...base, ...derive(base, files, s.settings), loadErrors: errors, ...dropHistory(s, new Set(byId.keys())) };
  });
}

/** What was changed in the tool on top of the files as loaded, in words, for the Reload dialog. Empty when nothing was. */
export function adjustments(s: AppState): string[] {
  const out: string[] = [];
  const edited = s.files.filter((f) => !isUnchanged(f)).length;
  if (edited) {
    // What was done, by the names it was done under ("Apply 4 fixes"); many, by their count.
    const steps = s.past.map((c) => c.label);
    const what = steps.length && steps.length <= 3 ? `: ${steps.join('; ')}` : steps.length ? `: ${steps.length} changes` : '';
    out.push(`${edited === 1 ? '1 file' : `${edited} files`} edited${what}`);
  }
  const count = (n: number, one: string) => (n ? `${n} ${one}${n === 1 ? '' : 's'}` : '');
  const pairs = [count(s.pairEdits.added.length, 'pair') && `${count(s.pairEdits.added.length, 'pair')} added`, count(s.pairEdits.removed.length, 'pair') && `${count(s.pairEdits.removed.length, 'pair')} removed`, count(Object.keys(s.pairEdits.kinds).length, 'pair') && `${count(Object.keys(s.pairEdits.kinds).length, 'pair')} checked at another level`].filter(Boolean);
  if (pairs.length) out.push(`Contrast pairs: ${pairs.join(', ')}`);
  if (s.themesCustomized) out.push('Theme edits');
  if (Object.keys(s.paletteOverrides).length) out.push('Palettes included or left out by hand');
  if (Object.keys(s.pins).length) out.push('Pinned palette steps');
  if (Object.keys(s.contrastEnds).length) out.push('Contrast ends chosen by hand');
  return out;
}

/** Swap in fresh versions of loaded files (same ids, same order). Their edit history is dropped. */
export function replaceFiles(updated: SourceFile[], errors: LoadError[] = []) {
  store.set((s) => {
    const byId = new Map(updated.map((f) => [f.id, f]));
    const files = s.files.map((f) => byId.get(f.id) ?? f);
    return { ...derive(s, files, s.settings), loadErrors: errors, ...dropHistory(s, new Set(byId.keys())) };
  });
}

export function removeFile(id: string) {
  store.set((s) => ({ ...derive(s, s.files.filter((f) => f.id !== id), s.settings), ...dropHistory(s, new Set([id])) }));
}

/** The loaded files and their history, to put back later (Cancel in the Add token files dialog). */
export type FileSnapshot = Pick<AppState, 'files' | 'themes' | 'themesCustomized' | 'past' | 'future' | 'loadErrors'>;

export function snapshotFiles(): FileSnapshot {
  const { files, themes, themesCustomized, past, future, loadErrors } = store.get();
  return { files, themes, themesCustomized, past, future, loadErrors };
}

/** Put back a snapshot: the same file objects, themes and undo history, with the checks run again. */
export function restoreFiles(snap: FileSnapshot) {
  store.set((s) => {
    const base = { ...s, themes: snap.themes, themesCustomized: snap.themesCustomized };
    return { ...derive(base, snap.files, s.settings, snap.themesCustomized ? snap.themes : undefined), past: snap.past, future: snap.future, loadErrors: snap.loadErrors };
  });
}

export function clearAll() {
  // Fixed colors and listed pairs came with the set that is cleared: they don't hold for the next one.
  store.set((s) => initial({ ...s.settings, fixedColors: {}, pairs: [] }));
}

export function setPaletteIncluded(id: string, included: boolean) {
  store.set((s) => ({ paletteOverrides: { ...s.paletteOverrides, [id]: included } }));
}

/** Set a palette's pinned step (an empty list unpins it). */
export function setPins(paletteId: string, steps: readonly string[]) {
  store.set((s) => ({ pins: { ...s.pins, [paletteId]: steps } }));
}

// ---------------------------------------------------------------------------
// Semantic pairs

/** Add a pair of the user's own. */
export function addPair(fg: string, bg: string, kind: PairKind) {
  const id = pairId(fg, bg);
  store.set(({ pairEdits: e }) => ({
    pairEdits: {
      ...e,
      added: e.added.some((p) => p.id === id) ? e.added : [...e.added, { id, fg, bg, kind, source: 'user' }],
      removed: e.removed.filter((r) => r !== id),
    },
  }));
}

/** Remove a pair: a user's pair is forgotten, a detected one is hidden. */
export function removePair(id: string) {
  store.set(({ pairEdits: e }) =>
    e.added.some((p) => p.id === id)
      ? { pairEdits: { ...e, added: e.added.filter((p) => p.id !== id) } }
      : { pairEdits: { ...e, removed: [...e.removed, id] } },
  );
}

export function setPairKind(id: string, kind: PairKind) {
  store.set(({ pairEdits: e }) => ({ pairEdits: { ...e, kinds: { ...e.kinds, [id]: kind } } }));
}

/** Forget the user's pair changes and use the pairs found by name. */
export function resetPairs() {
  store.set({ pairEdits: NO_PAIR_EDITS });
}

/** Pick the token a global end takes its lightness from. */
export function setContrastEnd(end: EndId, id: string) {
  store.set((s) => ({ contrastEnds: { ...s.contrastEnds, [end]: id } }));
}

// ---------------------------------------------------------------------------
// Themes

export function setActiveTheme(id: string) {
  store.set((s) => ({ activeTheme: id, model: s.themeModels.length ? activeModel(s.themeModels, id) : s.model }));
}

function editThemes(fn: (themes: Theme[], s: AppState) => Theme[]) {
  store.set((s) => derive(s, s.files, s.settings, fn(s.themes, s)));
}

let manualCount = 0;
const manualTheme = (name: string, fileIds: string[]): Theme => ({ id: `manual:${++manualCount}`, name, source: 'manual', fileIds, scope: {} });

/** Add a theme that reads every file; with no themes yet, start with two to compare. */
export function addTheme() {
  editThemes((themes, s) => {
    const all = s.files.filter((f) => !isMetaFile(f)).map((f) => f.id);
    if (themes.length === 0) return [manualTheme('Theme 1', all), manualTheme('Theme 2', all)];
    return [...themes, manualTheme(`Theme ${themes.length + 1}`, all)];
  });
}

/** Set how much contrast a theme's pairs must have. Like any theme edit, it keeps the themes as they are from now on. */
export function setThemeContrast(id: string, contrast: ContrastLevel) {
  editThemes((themes) => themes.map((t) => (t.id === id ? { ...t, contrast } : t)));
}

export function renameTheme(id: string, name: string) {
  editThemes((themes) => themes.map((t) => (t.id === id ? { ...t, name: name.trim() || t.name } : t)));
}

export function removeTheme(id: string) {
  editThemes((themes) => themes.filter((t) => t.id !== id));
}

export function setThemeFile(themeId: string, fileId: string, included: boolean) {
  editThemes((themes, s) =>
    themes.map((t) => {
      if (t.id !== themeId) return t;
      const want = new Set(included ? [...t.fileIds, fileId] : t.fileIds.filter((id) => id !== fileId));
      return { ...t, fileIds: s.files.map((f) => f.id).filter((id) => want.has(id)) };
    }),
  );
}

/** Forget edits and detect themes from the files again. */
export function resetThemes() {
  store.set((s) => derive({ ...s, themesCustomized: false }, s.files, s.settings));
}

export function setBusy(busy: boolean) {
  store.set({ busy });
}

export function setLoadErrors(loadErrors: LoadError[]) {
  store.set({ loadErrors });
}

/**
 * Change settings. Turning legacy support on or off re-prepares legacy files
 * from their original text (dropping their edit history).
 */
export function updateSettings(patch: Partial<Settings>) {
  store.set((s) => {
    const settings = { ...s.settings, ...patch };
    // Legacy formats have one switch, their check: a policy change sets it, and so does accepting them from a finding.
    if (patch.acceptLegacy !== undefined) settings.policy = withLegacy(settings.policy, settings.acceptLegacy);
    else if (patch.policy) settings.acceptLegacy = acceptsLegacy(settings.policy);
    saveSettings(settings);
    if (settings.acceptLegacy === s.settings.acceptLegacy) return { settings, ...derive(s, s.files, settings) };
    const legacy = s.files.filter((f) => f.format === 'legacy');
    const fresh = new Map(legacy.map((f) => [f.id, reprepare(f, settings)]));
    const files = s.files.map((f) => fresh.get(f.id) ?? f);
    return { settings, ...derive(s, files, settings), ...dropHistory(s, new Set(fresh.keys())) };
  });
}

/** Set the level one rule reports at; a rule set back to its default is dropped from the stored policy. */
export function setRuleLevel(id: string, level: Level) {
  updateSettings({ policy: cleanPolicy({ ...store.get().settings.policy, [id]: level }) });
}

/** Set several checks' levels at once (a whole section on or off): one change, one re-check. */
export function setRuleLevels(levels: Readonly<Record<string, Level>>) {
  updateSettings({ policy: cleanPolicy({ ...store.get().settings.policy, ...levels }) });
}

/** Back to the built-in severity policy. */
export function resetPolicy() {
  updateSettings({ policy: {} });
}

/** Put earlier work back on the files as loaded, as one undoable step: `texts` are files as `exportText` gave them. */
export function restoreTexts(label: string, texts: ReadonlyMap<string, string>) {
  store.set((s) => {
    const changes = s.files.flatMap((f) => {
      const text = texts.get(f.name);
      return text === undefined ? [] : [{ fileId: f.id, before: f.doc, after: parseJson(text, { json5: f.syntax === 'json5' }).doc }];
    });
    return changes.length ? { ...derive(s, swapDocs(s.files, changes, 'after'), s.settings), past: [...s.past, { label, changes, edits: [] }], future: [] } : {};
  });
}

/** Apply edits as one undoable command. */
export function applyEdits(label: string, edits: Edit[]) {
  store.set((s) => {
    const docs = new Map(s.files.map((f) => [f.id, f.doc]));
    for (const e of edits) {
      const doc = docs.get(e.fileId);
      if (!doc) throw new Error(`Unknown file ${e.fileId}`);
      docs.set(e.fileId, 'delete' in e ? deleteIn(doc, e.path) : 'rename' in e ? renameIn(doc, e.path, e.rename) : setIn(doc, e.path, e.value));
    }
    const changes = s.files
      .filter((f) => docs.get(f.id) !== f.doc)
      .map((f) => ({ fileId: f.id, before: f.doc, after: docs.get(f.id)! }));
    if (changes.length === 0) return {};
    return { ...derive(s, swapDocs(s.files, changes, 'after'), s.settings), past: [...s.past, { label, changes, edits }], future: [] };
  });
}

/**
 * Apply suggested fixes. Edits from all fixes form one undoable command;
 * setting changes apply directly.
 *
 * A fix can reveal a follow-up on the same token (renaming `value` to `$value`
 * exposes a legacy hex string). When several fixes are applied together,
 * those follow-ups are applied too, in the same command, until none remain.
 */
/** Returns how many of `fixes` were applied (one per token; the rest are offered again afterwards). */
export function applyFixes(fixes: Fix[], label = fixes.length === 1 ? fixes[0]!.label : `Apply ${fixes.length} fixes`): number {
  const settingPatch: Partial<Settings> = {};
  const edits: Edit[] = [];
  // One fix per token in a batch: two fixes worked out on their own can clash on the same token
  // (removing a "$type" so the reference gives it, and writing the value in place of that reference).
  // The others wait; checked again after this batch, each is offered again if it still applies.
  // Edits to different mode entries of one token (`$extensions.org.primer.overrides.dark`, `….dark-dimmed`) don't clash:
  // each claims its own entry, and waits only for an edit to the whole token.
  const whole = new Set<string>();
  const parts = new Map<string, Set<string>>();
  let applied = 0;
  for (const f of fixes) {
    if ('setting' in f) {
      Object.assign(settingPatch, f.setting);
      applied++;
      continue;
    }
    const claims = f.edits.map(editClaim);
    const clash = claims.some(({ token, entry }) => whole.has(token) || (entry === undefined ? parts.has(token) : parts.get(token)?.has(entry)));
    if (clash) continue;
    for (const { token, entry } of claims) {
      if (entry === undefined) whole.add(token);
      else parts.set(token, (parts.get(token) ?? new Set()).add(entry));
    }
    edits.push(...f.edits);
    applied++;
  }
  if (edits.length) {
    const depth = store.get().past.length;
    // Only problems that appear because of this batch count as follow-ups; others were left alone on purpose.
    const seen = new Set(store.get().model.issues.map(issueKey));
    applyEdits(label, orderEdits(edits));
    if (fixes.length > 1) {
      for (let pass = 0; pass < 3; pass++) {
        const fresh = store.get().model.issues.filter((i) => !seen.has(issueKey(i)));
        fresh.forEach((i) => seen.add(issueKey(i)));
        const follow = fresh.flatMap((i) => (i.fix && 'edits' in i.fix ? i.fix.edits : []));
        if (!follow.length) break;
        applyEdits(label, orderEdits(follow));
      }
      mergeCommandsSince(depth, label);
    }
  }
  if (Object.keys(settingPatch).length) updateSettings(settingPatch);
  return applied;
}

/** The token (or group) an edit is about: its file and the path up to the first "$" property. */
function editToken(e: Edit): string {
  const end = e.path.findIndex((k) => typeof k === 'string' && k.startsWith('$'));
  return [e.fileId, ...(end === -1 ? e.path : e.path.slice(0, end))].join('\u0000');
}

/** What an edit claims in a batch: its token, and the mode entry it writes when it writes only one (see `modeValues`). */
function editClaim(e: Edit): { token: string; entry?: string } {
  const token = editToken(e);
  const end = e.path.findIndex((k) => typeof k === 'string' && k.startsWith('$'));
  const rest = end === -1 ? [] : e.path.slice(end).map(String);
  // `$extensions` › (`mode` | vendor › `modes` | vendor `.modes`/`.overrides`) › mode name.
  const at = rest[0] !== '$extensions' ? -1 : rest[1] === 'mode' || /\.(modes|overrides)$/.test(rest[1] ?? '') ? 2 : rest[2] === 'modes' ? 3 : -1;
  return at > 0 && rest.length > at && 'value' in e ? { token, entry: rest.slice(0, at + 1).join('\u0000') } : { token };
}

const issueKey = (i: { code: string; fileId?: string; keyPath?: string[]; target?: string }) =>
  [i.code, i.fileId, (i.keyPath ?? []).join('\u0000'), i.target].join('\u0001');

/** Collapse the commands pushed after `depth` into one, so a single undo reverts the whole batch. */
function mergeCommandsSince(depth: number, label: string) {
  store.set((s) => {
    const merged = s.past.slice(depth);
    if (merged.length <= 1) return {};
    const firstBefore = new Map<string, JDoc>();
    for (const c of merged) for (const ch of c.changes) if (!firstBefore.has(ch.fileId)) firstBefore.set(ch.fileId, ch.before);
    const changes = [...firstBefore].map(([fileId, before]) => ({ fileId, before, after: s.files.find((f) => f.id === fileId)!.doc }));
    return { past: [...s.past.slice(0, depth), { label, changes, edits: merged.flatMap((c) => c.edits) }] };
  });
}

/**
 * Value edits first (deepest paths first), then renames and deletions, so a
 * rename never moves a node another edit in the batch still points at.
 */
function orderEdits(edits: Edit[]): Edit[] {
  const rank = (e: Edit) => ('value' in e ? 0 : 1);
  return [...edits].sort((a, b) => rank(a) - rank(b) || b.path.length - a.path.length);
}

export function undo() {
  store.set((s) => {
    const cmd = s.past.at(-1);
    if (!cmd) return {};
    return { ...derive(s, swapDocs(s.files, cmd.changes, 'before'), s.settings), past: s.past.slice(0, -1), future: [cmd, ...s.future] };
  });
}

/**
 * Take back one step, wherever it is in the history: the files go back to how
 * they were before it, and the steps made since are made again on top. An edit
 * of theirs that no longer applies (it worked on what the step changed) is
 * skipped. The later steps stay the same objects, so what points at them still
 * finds them. Redo is lost unless the step is the last, which is a plain undo.
 */
export function undoCommand(cmd: Command) {
  const s0 = store.get();
  const at = s0.past.indexOf(cmd);
  if (at < 0) return;
  if (at === s0.past.length - 1) return undo();
  store.set((s) => {
    const later = s.past.slice(at + 1);
    // Each file as it was right before the step: the earliest "before" from here on.
    const docs = new Map(s.files.map((f) => [f.id, f.doc]));
    for (const c of [...s.past.slice(at)].reverse()) for (const ch of c.changes) docs.set(ch.fileId, ch.before);
    for (const c of later) {
      const before = new Map(docs);
      for (const e of c.edits) {
        const doc = docs.get(e.fileId);
        if (!doc) continue;
        try {
          docs.set(e.fileId, 'delete' in e ? deleteIn(doc, e.path) : 'rename' in e ? renameIn(doc, e.path, e.rename) : setIn(doc, e.path, e.value));
        } catch {
          /* It depended on the step taken back. */
        }
      }
      c.changes = [...docs].filter(([id, d]) => before.get(id) !== d).map(([fileId, after]) => ({ fileId, before: before.get(fileId)!, after }));
    }
    const files = s.files.map((f) => (docs.get(f.id) !== f.doc ? { ...f, doc: docs.get(f.id)! } : f));
    return { ...derive(s, files, s.settings), past: [...s.past.slice(0, at), ...later.filter((c) => c.changes.length)], future: [] };
  });
}

export function redo() {
  store.set((s) => {
    const cmd = s.future[0];
    if (!cmd) return {};
    return { ...derive(s, swapDocs(s.files, cmd.changes, 'after'), s.settings), past: [...s.past, cmd], future: s.future.slice(1) };
  });
}

function swapDocs(files: SourceFile[], changes: Command['changes'], side: 'before' | 'after'): SourceFile[] {
  const byId = new Map(changes.map((c) => [c.fileId, c[side]]));
  return files.map((f) => (byId.has(f.id) ? { ...f, doc: byId.get(f.id)! } : f));
}

/** Forget changes to files that were removed or replaced; drop commands left empty. */
function dropHistory(s: AppState, ids: Set<string>): Pick<AppState, 'past' | 'future'> {
  const prune = (list: Command[]) =>
    list
      // A step that touched none of them stays the same step, so what points at it (a fix button's Undo) still finds it.
      .map((c) => (c.changes.some((ch) => ids.has(ch.fileId)) ? { ...c, changes: c.changes.filter((ch) => !ids.has(ch.fileId)), edits: c.edits.filter((e) => !ids.has(e.fileId)) } : c))
      .filter((c) => c.changes.length > 0);
  return { past: prune(s.past), future: prune(s.future) };
}
