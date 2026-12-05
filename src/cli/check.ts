import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { isLoadError, parseSource } from '../io/load';
import { fixPrompt, type PromptScope } from '../io/prompt';
import { DEFAULT_SETTINGS } from '../model/defaults';
import type { SourceFile } from '../model/types';
import { addFiles, clearAll, store, updateSettings, type LoadError } from '../state/app';
import { settingsFrom } from '../state/settings';
import { contrastRule } from '../state/pairs';

/**
 * DTsanity's check, offline, for a folder of token files:
 *
 *   dtsanity [folder] [--summary | --json] [--rules a,b] [--config file]
 *
 * Prints the report a fresh DTsanity tab gives for those files: the same
 * findings, numbered the same way. With --summary, only the counts by rule;
 * with --rules, only those rules' findings, as a group's findings report has them;
 * with --json, each finding as data (rule, the report's line, how many places,
 * whether it is counted), numbered as the report numbers them.
 *
 * Settings come from a configuration file: --config, or dtsanity.config.json
 * in the folder (the same settings the page keeps: contrast target, the
 * color-vision distance, legacy formats, and each check's level). See
 * docs/how-dtsanity-reads.md.
 * Reads the files and writes nothing; nothing is sent anywhere. Legacy formats
 * are accepted, as in the round tests.
 */

const args = process.argv.slice(2);
const HELP = `DTsanity: checks design token files against the DTCG format, tier references,
color contrast (WCAG 2.2 or APCA) and color-blind accessibility. It only reads
the files: nothing is written, and nothing is sent anywhere.

Usage: dtsanity [folder] [options]

  folder           The token files to check, in any subfolder (default: this folder).
                   node_modules and folders starting with "." are skipped.
  --summary        Only the counts, by rule.
  --json           Each finding as data: rule, line, places, whether it counts.
  --rules a,b      Only these rules' findings.
  --config file    Settings (contrast target, legacy formats, each rule's level).
                   Default: dtsanity.config.json in the folder, if there is one.
  --version        The version.
  --help           This help.

Without options, it prints the findings report, the same one the page at
https://dtsanity.com copies, ready to hand to an assistant. Exit code: 0 when
nothing counted is found, 1 when findings remain, 2 when it can't run.`;
if (args.includes('--help') || args.includes('-h')) {
  console.log(HELP);
  process.exit(0);
}
if (args.includes('--version') || args.includes('-v')) {
  console.log(__VERSION__);
  process.exit(0);
}
const summary = args.includes('--summary');
const json = args.includes('--json');
const rulesAt = args.indexOf('--rules');
const configAt = args.indexOf('--config');
const rules = rulesAt >= 0 ? (args[rulesAt + 1] ?? '').split(',').filter(Boolean) : [];
const valueAt = new Set([rulesAt + 1, configAt + 1].filter((i) => i > 0));
const dir = resolve(args.find((a, i) => !a.startsWith('-') && !valueAt.has(i)) ?? '.');
const fail = (message: string) => {
  console.error(`dtsanity: ${message}\nRun dtsanity --help for how to use it.`);
  process.exit(2);
};
if (!existsSync(dir) || !statSync(dir).isDirectory()) fail(`no folder at ${dir}`);
const unknown = args.filter((a, i) => a.startsWith('-') && !valueAt.has(i) && !['--summary', '--json', '--rules', '--config'].includes(a));
if (unknown.length) fail(`unknown option ${unknown.join(', ')}`);
if (configAt >= 0 && !existsSync(resolve(args[configAt + 1] ?? ''))) fail(`no configuration file at ${resolve(args[configAt + 1] ?? '')}`);
/** The configuration file: named with --config, or dtsanity.config.json in the folder. */
const CONFIG = 'dtsanity.config.json';
const configPath = configAt >= 0 ? resolve(args[configAt + 1] ?? CONFIG) : existsSync(join(dir, CONFIG)) ? join(dir, CONFIG) : undefined;
const only = new Set(rules);
const scope: PromptScope | undefined = rules.length
  ? {
      issue: (i) => only.has(i.code),
      pair: (r) => only.has(contrastRule(r.pair)) || only.has('cvd-pair'),
      sibling: () => only.has('cvd-siblings'),
      scales: rules.some((r) => r.startsWith('scale-')),
      typography: rules.some((r) => r.startsWith('type-')),
      files: only.has('unreadable-file'),
    }
  : undefined;

const walk = (d: string): string[] =>
  readdirSync(d)
    .sort()
    .flatMap((n) => {
      const p = join(d, n);
      // Installed packages and hidden folders (.git) hold no token files of the project's own.
      if (statSync(p).isDirectory()) return n === 'node_modules' || n.startsWith('.') ? [] : walk(p);
      return /\.json[5c]?$/.test(n) && n !== CONFIG ? [p] : [];
    });

// Legacy formats are accepted unless the configuration says otherwise.
const settings = settingsFrom({ ...DEFAULT_SETTINGS, acceptLegacy: true, ...(configPath ? JSON.parse(readFileSync(configPath, 'utf8')) : {}) });
const files: SourceFile[] = [];
const unreadable: LoadError[] = [];
for (const p of walk(dir)) {
  const name = relative(dir, p);
  const r = parseSource({ name, text: readFileSync(p, 'utf8'), origin: 'file' }, settings);
  // A file with no design tokens in it is set aside, as on the page: not a finding.
  if (isLoadError(r)) {
    if (!r.skipped) unreadable.push(r);
  }
  else files.push(r);
}

clearAll();
updateSettings(settings);
// Files that aren't valid JSON are findings of their own, as in the app.
addFiles(files, unreadable);
// The output is read whole, so every place stays on its finding's line (no places file).
const p = fixPrompt(store.get(), scope, { appendix: false });
const byRule = [...p.text.matchAll(/^## .+ \[([a-z0-9-]+)\] \((\d+)\)$/gm)].map((m) => `${m[1]} ${m[2]}`);

if (json) console.log(JSON.stringify({ build: __VERSION__, count: p.count, more: p.more, findings: p.entries.map((e, i) => ({ no: i + 1, ...e })) }, null, 2));
else if (summary) console.log(`${p.count} counted + ${p.more} others\n${byRule.join('\n') || 'nothing found'}`);
else console.log(p.text);
process.exitCode = p.count ? 1 : 0;
