import { COMPARISON_ID, type ComparisonData } from '../io/comparison';
import { isLoadError, parseSource } from '../io/load';
import { store, addFiles, updateSettings, type LoadError } from '../state/app';
import { baselineOf, changes, compare } from '../state/compare';
import { pairsOf } from '../state/pairs';
import { keepSettingsHere } from '../state/settings';
import type { SourceFile } from '../model/types';
import { goTo, type ViewId } from './nav';

/** The view where the change shows: pairs first, then the scales, else the tokens themselves. */
function viewOfChange(): ViewId {
  const s = store.get();
  const changed = new Set(changes(compare(s)).map((x) => x.id));
  if (!changed.size) return 'tokens';
  const rows = pairsOf(s).rows.filter((r) => changed.has(r.pair.fg) || changed.has(r.pair.bg));
  return rows.some((r) => r.tier === 'semantic') ? 'semantic' : rows.length ? 'components' : 'colors';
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
  store.set({ baseline: baselineOf(data.label, data.before, data.settings) });
  addFiles(files, errors);
  goTo(viewOfChange());
  open();
}
