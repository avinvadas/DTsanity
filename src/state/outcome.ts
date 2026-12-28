import { VISIONS } from '../color/cvd';
import { formatContrast } from '../contrast/metrics';
import type { Issue, Severity } from '../model/types';
import { ruleTitle } from '../model/rules';
import { RULES } from '../policy/rules';
import { mergeModels } from '../themes/merge';
import type { AppState } from './app';
import { hasChanges, originalState } from './compare';
import { keep } from './keep';
import { contrastRule, pairsOf, siblingFails } from './pairs';
import { sourceOf } from './review';

/**
 * What a change did to the findings: which are gone, which are still there, and which it brought. A fix for one
 * finding can cause another, so this is said before anyone approves the change. A finding that was there and got
 * worse (fails in another theme, or by more) counts with the new ones: the change is what did it.
 */

/** Where a finding holds: a theme, how far from passing (more is worse), and that in words. */
interface Place {
  bad: number;
  text: string;
}

export interface Finding {
  /** The same in every check of the same set, whatever the wording. */
  key: string;
  rule: string;
  sev: Severity;
  title: string;
  /** The tokens it is about: for a pair, the foreground and the background. */
  tokens: string[];
  /** By theme name; one unnamed place for a finding about the files. */
  places: Map<string, Place>;
}

export interface Fresh extends Finding {
  /** It was there before, and got worse. */
  worse: boolean;
  /** Where it is new or worse, with what it was there. */
  at: { theme: string; text: string; was?: string }[];
}

export interface Outcome {
  solved: Finding[];
  open: Finding[];
  fresh: Fresh[];
}

const titleOf = (rule: string) => RULES.find((r) => r.id === rule)?.title ?? ruleTitle(rule);
const visionName = (id: string) => VISIONS.find((v) => v.id === id)?.short ?? id;
/** Rounding, and a color stored another way, is no change for the worse. */
const WORSE_BY = 1.02;

/** Every finding that counts, as the Issues view counts them: notes are left out. */
function findingsIn(s: AppState): Map<string, Finding> {
  const out = new Map<string, Finding>();
  const names = s.themeModels.length ? s.themeModels.map((m) => m.theme.name) : [''];
  const fileName = new Map(s.files.map((f) => [f.id, f.name]));
  const repeats = new Map<string, number>();
  const issues: Issue[] = (s.themeModels.length ? mergeModels(s.themeModels) : s.model).issues;
  for (const i of issues) {
    if (i.severity === 'info') continue;
    const base = JSON.stringify(['i', i.code, fileName.get(i.fileId ?? '') ?? '', i.keyPath ?? [], i.target ?? '']);
    const n = repeats.get(base) ?? 0;
    repeats.set(base, n + 1);
    out.set(`${base}${n}`, { key: `${base}${n}`, rule: i.code, sev: i.severity, title: titleOf(i.code), tokens: i.target ? [i.target] : [], places: new Map([['', { bad: 1, text: i.message }]]) });
  }
  const { rows, siblings } = pairsOf(s);
  for (const r of rows) {
    const tokens = [r.pair.fg, r.pair.bg];
    if (!r.pass && r.tone !== 'info') {
      const places = new Map<string, Place>();
      r.seen.normal.forEach((c, t) => {
        const miss = c && !c.pass ? c.results.find((x) => !x.pass) : undefined;
        if (!miss) return;
        const value = Math.abs(miss.value);
        places.set(names[t] ?? '', { bad: miss.level.threshold / Math.max(value, 0.01), text: `${formatContrast(miss.value, miss.level.metric)}, needs ${miss.level.threshold} (${miss.level.short})` });
      });
      const rule = contrastRule(r.pair);
      out.set(`c${r.pair.id}`, { key: `c${r.pair.id}`, rule, sev: r.tone, title: titleOf(rule), tokens, places });
    }
    if (r.cvdFails.length && r.cvdTone !== 'info') {
      const places = new Map<string, Place>();
      names.forEach((name, t) => {
        if (!r.seen.normal[t]?.pass) return;
        const fails = r.cvdFails.filter((v) => r.seen[v][t] && !r.seen[v][t]!.pass);
        if (fails.length) places.set(name, { bad: fails.length, text: `too faint with ${fails.map(visionName).join(', ')}` });
      });
      if (places.size) out.set(`v${r.pair.id}`, { key: `v${r.pair.id}`, rule: 'cvd-pair', sev: r.cvdTone, title: titleOf('cvd-pair'), tokens, places });
    }
  }
  for (const g of siblings) {
    if (!siblingFails(g) || g.tone === 'info') continue;
    const places = new Map<string, Place>();
    g.checks.forEach((c, t) => {
      const fails = [...new Set((c?.results ?? []).filter((x) => !x.pass && x.vision !== 'achroma').map((x) => x.vision))];
      if (fails.length) places.set(names[t] ?? '', { bad: fails.length, text: `too alike with ${fails.map(visionName).join(', ')}` });
    });
    out.set(`g${g.group.id}`, { key: `g${g.group.id}`, rule: 'cvd-siblings', sev: g.tone ?? 'warning', title: titleOf('cvd-siblings'), tokens: g.group.members, places });
  }
  return out;
}
/** The findings of one version against those of another. */
export function outcomeBetween(before: AppState, after: AppState): Outcome {
  const [was, now] = [findingsIn(before), findingsIn(after)];
  const solved = [...was.values()].filter((f) => !now.has(f.key));
  const open: Finding[] = [];
  const fresh: Fresh[] = [];
  for (const f of now.values()) {
    const old = was.get(f.key);
    const at = [...f.places].flatMap(([theme, p]) => {
      const o = old?.places.get(theme);
      // A message can count other things in the set, so an issue is only ever there or not.
      if (o && p.bad <= o.bad * WORSE_BY) return [];
      return [{ theme, text: p.text, ...(o ? { was: o.text } : {}) }];
    });
    if (at.length) fresh.push({ ...f, worse: !!old, at });
    else open.push(f);
  }
  // What matters most first: alerts, then new before worse, and what the standards exempt last.
  const rank = (f: Fresh) => (f.rule === 'contrast-inactive' ? 4 : f.sev === 'alert' ? 0 : 2) + (f.worse ? 1 : 0);
  fresh.sort((a, b) => rank(a) - rank(b));
  return { solved, open, fresh };
}

const kept = keep<Outcome>(2);
const NONE: Outcome = { solved: [], open: [], fresh: [] };
/** What the change on screen did to the findings, against what it is compared with. */
export const outcomeOf = (s: AppState): Outcome => kept([s.files, s.themes, s.themeModels, s.model, s.settings, s.baseline, s.pairEdits], () => (hasChanges(s) ? outcomeBetween(originalState(s), s) : NONE));

/** How many of each rule, most first: "Low text contrast: 3". */
export function byRule(list: readonly Finding[]): { title: string; n: number }[] {
  const n = new Map<string, number>();
  for (const f of list) n.set(f.title, (n.get(f.title) ?? 0) + 1);
  return [...n].map(([title, count]) => ({ title, n: count })).sort((a, b) => b.n - a.n);
}

/** What tells a new problem from the same one at another value: one a person accepted is only accepted as it was. */
export const signature = (f: Fresh) => JSON.stringify([f.key, f.at.map((x) => [x.theme, x.text])]);

/** Where a new problem is and by how much, in words; in one theme when it is asked for. */
export function placeText(f: Fresh, theme?: string): string {
  const [at, ...more] = theme === undefined ? f.at : f.at.filter((x) => !x.theme || x.theme === theme);
  if (!at) return '';
  return `${at.theme && theme === undefined ? `${at.theme}: ` : ''}${at.text}${at.was ? `, was ${at.was}` : ''}${more.length ? `; also in ${more.map((x) => x.theme).join(', ')}` : ''}`;
}
/** The tokens it is about: "text on background" for a pair. */
export const aboutText = (f: Finding): string =>
  f.tokens.length > 3 ? `${f.tokens.slice(0, 3).join(', ')} and ${f.tokens.length - 3} more` : f.tokens.join(f.key.startsWith('c') || f.key.startsWith('v') ? ' on ' : ', ');

/** "12 solved · 3 new · 20 still open". */
export function countsText({ solved, open, fresh }: Outcome): string {
  const worse = fresh.filter((f) => f.worse).length;
  const n = (x: number, of: string) => `${x.toLocaleString('en-US')} ${of}`;
  return [n(solved.length, 'solved'), n(fresh.length - worse, 'new'), worse ? n(worse, 'worse') : '', n(open.length, 'still open')].filter(Boolean).join(' · ');
}

const keptCauses = keep<Map<string, Fresh[]>>(1);
/** The new problems each changed token causes, by the token whose value was changed. */
export const causesOf = (s: AppState): ReadonlyMap<string, readonly Fresh[]> =>
  keptCauses([outcomeOf(s)], () => {
    const out = new Map<string, Fresh[]>();
    const themes = s.themeModels.length ? s.themeModels.map((m) => m.theme.name) : [''];
    for (const f of outcomeOf(s).fresh) {
      const at = f.at.some((x) => themes.includes(x.theme)) ? f.at.map((x) => themes.indexOf(x.theme)).filter((t) => t >= 0) : themes.map((_, t) => t);
      const sources = new Set(f.tokens.flatMap((id) => at.map((t) => sourceOf(s, id, t)).filter((x) => x !== undefined)));
      for (const id of sources) out.set(id, [...(out.get(id) ?? []), f]);
    }
    return out;
  });
