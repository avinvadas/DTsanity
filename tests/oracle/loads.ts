import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { isLoadError, parseSource } from '../../src/io/load';
import type { Issue, Settings, SourceFile } from '../../src/model/types';
import { addFiles, clearAll, store, updateSettings, type AppState } from '../../src/state/app';
import { findings, findingTotal, issuesOf } from '../../src/ui/findings';
import { tokensOf, type TokenView } from './samples';

/**
 * A folder loaded as the app loads it, for comparing two loads of a token set
 * (npm run compare). Everything stays on this machine.
 */

/** The token files in a folder and its subfolders, in name order. */
export function folderFiles(dir: string): { name: string; text: string }[] {
  const walk = (d: string): string[] =>
    readdirSync(d)
      .sort()
      .flatMap((n) => {
        const p = join(d, n);
        return statSync(p).isDirectory() ? walk(p) : /\.json[5c]?$/.test(n) ? [p] : [];
      });
  return walk(dir).map((p) => ({ name: relative(dir, p), text: readFileSync(p, 'utf8') }));
}

export interface LoadedFinding {
  /** Survives a reload: rule, file and place, not line numbers or wording. */
  key: string;
  kind: string;
  rule: string;
  severity: string;
  file: string;
  place: string;
  message: string;
}

export interface Loaded {
  s: AppState;
  /** Issues found, as the app counts them. */
  total: number;
  /** Every finding the app shows, info included. */
  all: LoadedFinding[];
  unread: string[];
  /** Per theme ("(no themes)" without any): every token's resolved value. */
  values: Map<string, Map<string, TokenView>>;
}

/** Loads a folder with these settings, as a fresh tab of the app would. */
export function loadFolder(dir: string, settings: Settings): Loaded {
  clearAll();
  updateSettings(settings);
  const unread: string[] = [];
  const loaded: SourceFile[] = [];
  for (const f of folderFiles(dir)) {
    const r = parseSource({ name: f.name, text: f.text, origin: 'file' }, settings);
    if (isLoadError(r)) unread.push(`${f.name}: ${r.message}${r.line ? ` (line ${r.line}${r.col ? `:${r.col}` : ''})` : ''}`);
    else loaded.push(r);
  }
  addFiles(loaded);
  const s = store.get();
  const name = new Map(s.files.map((f) => [f.id, f.name]));
  const all: LoadedFinding[] = [];
  const issue = (i: Issue): LoadedFinding => {
    const file = (i.fileId && name.get(i.fileId)) || '';
    const place = i.target ?? i.keyPath?.join('.') ?? '';
    // Not the message: a correction that changes only what a finding says (a partly fixed value) leaves the finding where it was.
    return { key: [i.code, file, place, (i.themes ?? []).join(',')].join(' | '), kind: i.code.startsWith('tier-') ? 'tiers' : 'format', rule: i.code, severity: i.severity, file, place, message: i.message ?? '' };
  };
  for (const i of issuesOf(s)) all.push(issue(i));
  const f = findings(s);
  for (const r of f.contrast)
    all.push({ key: `contrast | ${r.pair.fg} | ${r.pair.bg}`, kind: 'contrast', rule: 'contrast', severity: r.tone ?? '', file: '', place: `${r.pair.fg} on ${r.pair.bg}`, message: `Fails contrast (${r.tier} pair)` });
  for (const r of f.vision)
    all.push({ key: `vision | ${r.pair.fg} | ${r.pair.bg}`, kind: 'vision', rule: 'color-vision', severity: r.cvdTone ?? '', file: '', place: `${r.pair.fg} on ${r.pair.bg}`, message: `Fails with ${r.cvdFails.join(', ')}` });
  for (const g of f.groups) all.push({ key: `status | ${g.group.id}`, kind: 'vision', rule: 'status-colors', severity: g.tone ?? '', file: '', place: g.group.id, message: 'Status colors hard to tell apart' });
  const names = s.themeModels.length ? s.themeModels.map((m) => m.theme.name) : ['(no themes)'];
  const values = new Map(tokensOf(s).map((m, i) => [names[i]!, m]));
  return { s, total: findingTotal(f), all, unread, values };
}

/** What is in `xs` and not in `ys`, matched as multisets: two findings of one rule at one place pair up one for one. */
export function minus(xs: LoadedFinding[], ys: LoadedFinding[]): LoadedFinding[] {
  const left = new Map<string, number>();
  for (const y of ys) left.set(y.key, (left.get(y.key) ?? 0) + 1);
  return xs.filter((x) => {
    const n = left.get(x.key) ?? 0;
    if (n) left.set(x.key, n - 1);
    return !n;
  });
}
