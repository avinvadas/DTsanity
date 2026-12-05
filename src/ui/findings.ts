import type { Fix, Issue } from '../model/types';
import type { AppState } from '../state/app';
import { pairsOf, siblingFails, type PairRow, type SiblingRow } from '../state/pairs';
import { mergeModels } from '../themes/merge';
import { severest } from '../policy/rules';
import type { Severity } from '../model/types';
import { h, icon, plural, severityIcon } from './dom';
import { promptRow } from './prompt-link';
import type { PromptScope } from '../io/prompt';

/**
 * The four kinds of findings (format, tiers, contrast, color blindness) and
 * the cards that sum them up: on top of the phone layout and of the desktop
 * Issues view, each card a link to where its findings are listed.
 */

export type FindingKind = 'format' | 'tiers' | 'contrast' | 'vision';

const isTier = (i: Issue) => i.code.startsWith('tier-');

/** Issues across every theme, as the findings report sees them. */
export const issuesOf = (s: AppState): Issue[] => (s.themeModels.length ? mergeModels(s.themeModels) : s.model).issues;

export interface Findings {
  format: Issue[];
  tiers: Issue[];
  fixable: Fix[];
  /** Counted issues that come with a one-click fix (file edits or a setting). */
  withFix: number;
  contrast: PairRow[];
  vision: PairRow[];
  groups: SiblingRow[];
}

export function findings(s: AppState): Findings {
  const issues = issuesOf(s).filter((i) => i.severity !== 'info');
  const pairs = pairsOf(s);
  return {
    format: issues.filter((i) => !isTier(i)),
    tiers: issues.filter(isTier),
    fixable: issues.filter((i) => i.fix && 'edits' in i.fix).map((i) => i.fix!),
    withFix: issues.filter((i) => i.fix).length,
    // Info-level findings are suggestions: listed where they are, not counted here.
    contrast: pairs.rows.filter((r) => !r.pass && r.tone !== 'info'),
    vision: pairs.rows.filter((r) => r.cvdFails.length && r.cvdTone !== 'info'),
    groups: pairs.siblings.filter((g) => siblingFails(g) && g.tone !== 'info'),
  };
}

/** The severity each kind of finding shows at: the severest of its findings, by the policy. */
export function findingTones(f: Findings): Record<FindingKind, Severity | undefined> {
  return {
    format: severest(f.format.map((i) => i.severity)),
    tiers: severest(f.tiers.map((i) => i.severity)),
    contrast: severest(f.contrast.map((r) => r.tone)),
    vision: severest([...f.vision.map((r) => r.cvdTone), ...f.groups.map((g) => g.tone)]),
  };
}

/** Every finding the cards count, as the Issues label and title say it. */
export const findingTotal = (f: Findings) => f.format.length + f.tiers.length + f.contrast.length + f.vision.length + f.groups.length;

/**
 * Each counted finding as a key that stays the same across a fresh check: an issue by its rule,
 * file, place and token (not its message, whose numbers can change), a pair by its two tokens,
 * a group by its name. Repeated keys are kept: they count apart.
 */
export function findingKeys(f: Findings): string[] {
  const issue = (i: Issue) => ['i', i.code, i.fileId, (i.keyPath ?? []).join('\u0000'), i.target].join('\u0001');
  return [
    ...f.format.map(issue),
    ...f.tiers.map(issue),
    ...f.contrast.map((r) => `c\u0001${r.pair.id}`),
    ...f.vision.map((r) => `v\u0001${r.pair.id}`),
    ...f.groups.map((g) => `g\u0001${g.group.id}`),
  ];
}

/** How many findings a fresh check no longer counts, and how many it counts that it didn't before. */
export function findingChange(before: Findings, after: Findings): { gone: number; added: number } {
  const left = new Map<string, number>();
  for (const k of findingKeys(before)) left.set(k, (left.get(k) ?? 0) + 1);
  let added = 0;
  for (const k of findingKeys(after)) {
    const n = left.get(k) ?? 0;
    if (n) left.set(k, n - 1);
    else added++;
  }
  return { gone: [...left.values()].reduce((a, b) => a + b, 0), added };
}

/** What a fresh check after a change found, said after the change: "Checked again: 14 findings gone, 1 new". */
export function changeText({ gone, added }: { gone: number; added: number }): string {
  if (!gone && !added) return 'Checked again: no finding changed';
  const parts = [gone ? `${plural(gone, 'finding')} gone` : '', added ? (gone ? `${added} new` : `${plural(added, 'new finding')}`) : ''].filter(Boolean);
  return `Checked again: ${parts.join(', ')}`;
}

/** Every file was read and nothing is left to fix: the findings report has nothing to say. */
export const allClear = (s: AppState) => s.files.length > 0 && s.loadErrors.length === 0 && findingTotal(findings(s)) === 0;


/** What is left after the fixes applied so far, by kind, for CHANGES.md: "Format: 3 (1 with a one-click fix)". */
export function openLines(f: Findings): string[] {
  const fixed = (xs: Issue[]) => {
    const n = xs.filter((i) => i.fix).length;
    return n ? ` (${n} with a one-click fix in DTsanity)` : '';
  };
  const out: string[] = [];
  if (f.format.length) out.push(`Format: ${plural(f.format.length, 'issue')}${fixed(f.format)}`);
  if (f.tiers.length) out.push(`Tiers: ${plural(f.tiers.length, 'issue')}${fixed(f.tiers)}`);
  if (f.contrast.length) out.push(`Contrast: ${plural(f.contrast.length, 'pair')} below the target`);
  const vision = f.vision.length + f.groups.length;
  if (vision) out.push(`Color blindness: ${plural(vision, 'finding')}`);
  return out;
}

/**
 * What DTsanity can fix of the issues found, and what is left to the user:
 * the sentence, and the findings report's scope for the rest (none when
 * everything has a fix).
 */
export function fixableText(withFix: number, total: number): { text: string; scope?: PromptScope } {
  if (withFix === total) return { text: total === 1 ? 'It has a one-click fix here.' : 'Each has a one-click fix here.' };
  // The ones counted without a fix: issues with none, and the contrast, color-vision and scale findings (info notes aside).
  const scope = { issue: (i: Issue) => !i.fix && i.severity !== 'info', pair: (r: PairRow) => r.tone !== 'info' || r.cvdTone !== 'info', sibling: (g: SiblingRow) => g.tone !== 'info', scales: true, typography: true, files: true };
  return { text: withFix ? `${withFix} can be fixed here in one click. For the other ${total - withFix}, a file update is needed.` : 'None has a one-click fix here: a file update is needed.', scope };
}

/** The same as a line of its own, with the findings report for the rest. */
export function fixableLine(withFix: number, total: number, copy = true): HTMLElement {
  const { text, scope } = fixableText(withFix, total);
  // Phones copy only from their footer: the line alone there.
  return copy && scope ? promptRow(text, scope, 'findings-fixable') : h('p', { class: 'findings-fixable' }, text);
}

/** "Issues found (N)" over a card per kind; `go` takes the reader to that kind's findings, `href` names it for the link. */
export function findingCards(f: Findings, go: (kind: FindingKind) => void, href: (kind: FindingKind) => string, copy = true, title = true, fixable = true) {
  const vision = f.vision.length + f.groups.length;
  const tone = findingTones(f);
  const kinds: [FindingKind, string, number, Severity][] = [
    ['format', 'DTCG format', f.format.length, tone.format ?? 'warning'],
    ['tiers', 'Tier references', f.tiers.length, tone.tiers ?? 'warning'],
    ['contrast', 'Color contrast', f.contrast.length, tone.contrast ?? 'warning'],
    ['vision', 'Color-blind accessibility', vision, tone.vision ?? 'warning'],
  ];
  const total = findingTotal(f);
  const card = ([kind, title, n, tone]: (typeof kinds)[number]) =>
    h(
      'a',
      { class: `finding-card${n ? ` ${tone}` : ' ok'}`, href: href(kind), onclick: (e: Event) => (e.preventDefault(), go(kind)) },
      h('span', { class: 'finding-card-head' }, n ? severityIcon(tone) : h('span', { class: 'finding-ok' }, icon('check')), title),
      h('span', { class: 'finding-card-n' }, n ? String(n) : 'OK'),
    );
  return h(
    'section',
    { class: 'findings' },
    // A clean set is rewarded right here: green, led by the same check as the cards.
    // Where the page's own title already says it (the Issues view), the cards come without one.
    !title
      ? null
      : total
        ? h('h2', { class: 'findings-title' }, `Issues found (${total})`)
        : h('h2', { class: 'findings-title all-clear' }, h('span', { class: 'finding-ok', 'aria-hidden': 'true' }, icon('check')), 'No issues found'),
    // Where the page's summary line says it (the Issues view), not again here.
    total && fixable ? fixableLine(f.withFix, total, copy) : null,
    h('nav', { class: 'finding-cards', 'aria-label': 'Findings' }, kinds.map(card)),
  );
}
