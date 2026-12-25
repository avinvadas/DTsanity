import { COMPARISON_ID, type ComparisonData } from '../io/comparison';
import { isLoadError, parseSource } from '../io/load';
import { store, addFiles, restoreTexts, updateSettings, type LoadError } from '../state/app';
import { onlyChanges } from '../state/changed';
import { baselineOf, changes, compare } from '../state/compare';
import { palettesOf } from '../state/palettes';
import { pairsOf } from '../state/pairs';
import { keepSettingsHere } from '../state/settings';
import type { SourceFile } from '../model/types';
import { startLine } from './line';
import { reviewEnds, startReview } from './review';
import { isUnchanged } from '../io/export';
import { goTo, type ViewId } from './nav';

/** The view where the change shows: pairs first, then the scales, else the tokens themselves. */
function viewOfChange(): ViewId {
  const s = store.get();
  const list = changes(compare(s));
  const changed = new Set(list.map((x) => x.id));
  if (!changed.size) return 'tokens';
  const rows = pairsOf(s).rows.filter((r) => changed.has(r.pair.fg) || changed.has(r.pair.bg));
  if (rows.length) return rows.some((r) => r.tier === 'semantic') ? 'semantic' : 'components';
  // The scales show one theme, the first: a change in another is seen in the list, which has them all.
  const scales = palettesOf(s);
  const base = new Set([...scales.palettes.filter((p) => p.included).flatMap((p) => p.swatches), ...scales.loose].map((x) => x.token.id));
  return list.some((x) => x.theme === 0 && base.has(x.id)) ? 'colors' : 'tokens';
}

/** Start on the comparison `dtsanity compare` wrote into this copy of the page, if it is one. */
export function startComparison(open: () => void) {
  const holder = document.getElementById(COMPARISON_ID);
  if (!holder) return;
  const data = JSON.parse(holder.textContent ?? '') as ComparisonData;
  holder.remove();
  // The settings are the folder's: they don't become this browser's.
  keepSettingsHere();
  updateSettings(data.settings);
  const files: SourceFile[] = [];
  const errors: LoadError[] = [];
  for (const f of data.after) {
    const r = parseSource({ ...f, origin: 'file' }, data.settings);
    if (!isLoadError(r)) files.push(r);
    else if (!r.skipped) errors.push(r);
  }
  store.set({ baseline: { ...baselineOf(data.label, data.before, data.settings), ...(data.review ? { review: true as const } : {}) } });
  addFiles(files, errors);
  goTo(viewOfChange());
  if (data.review) {
    // What there is to decide on, and nothing under the line: each choice shows its two colors.
    if (data.review.draft.length) restoreTexts('Your choices so far', new Map(data.review.draft.map((f) => [f.name, f.text])));
    onlyChanges.set({ on: true });
    startReview();
    if (data.line) startLine(data.line, reviewEnds);
    return;
  }
  document.title = 'Before and after · DTsanity';
  // A page one has edited keeps its tab: the edits are nowhere else.
  if (data.line) startLine(data.line, { free: () => store.get().files.every(isUnchanged) });
  open();
}
