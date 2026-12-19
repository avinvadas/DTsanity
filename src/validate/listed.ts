import { makeIssue } from '../model/build';
import type { Issue, Model, Settings } from '../model/types';
import { colorTokenIds } from '../semantic/pairs';

/**
 * Pairs the settings list that can't be checked: an entry without both sides, or one naming a
 * token that isn't a color here in any theme. Said, so a pair that was renamed or mistyped
 * never passes for one that was checked.
 */
export function listedPairIssues(models: readonly Model[], settings: Settings): Issue[] {
  if (!settings.pairs.length || !models.some((m) => m.tokens.size)) return [];
  const ids = new Set(colorTokenIds(models));
  const issue = (message: string) => makeIssue('warning', 'references', 'pair-not-found', message);
  const missing = new Set<string>();
  return settings.pairs.flatMap((p) => {
    if ('unread' in p) return [issue(`A pair listed in the settings can't be read: ${p.unread}. Each needs a “foreground” and a “background”, both token names.`)];
    return [p.fg, p.bg].flatMap((id) => {
      if (ids.has(id) || missing.has(id)) return [];
      missing.add(id);
      return [issue(`The pairs listed in the settings name “${id}”, which isn't a color token in these files, so its pairs aren't checked.`)];
    });
  });
}
