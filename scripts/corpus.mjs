// node scripts/corpus.mjs [set …] [--check]
//
// The maturity record: runs the offline check on every sample set, matches each
// finding to its reviewed verdict in corpus/verdicts/<set>.json, and writes
//   corpus/report.md    — the grades, for people
//   corpus/report.json  — the same, for tools
//   corpus/queue/<set>.json — the findings of each set still waiting for a verdict
// With --check, exits 1 when a finding reviewed as right is no longer found
// (a regression), so a change can't quietly lose what DTsanity got right.
//
// The score is about precision: how often a check is right when it speaks.
// Misses are recorded, but don't hold a check back. See corpus/README.md.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fileOfKey, idsOfKey, keyOf, placesOf } from './corpus-key.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const SAMPLES = join(ROOT, 'samples');
const CORPUS = join(ROOT, 'corpus');
const CLI = join(ROOT, 'dist-cli', 'dtsanity-check.mjs');

/** Findings reviewed per check and set: enough to judge, not so many that one big set outweighs the rest. */
const SAMPLE = 20;
/** The grades, from least to most trusted; the first a check meets, from the top, is its grade. */
const GRADES = [
  { grade: 'Stable', systems: 6, precision: 0.95, reviewed: 100, human: 0.3 },
  { grade: 'Beta', systems: 3, precision: 0.8, reviewed: 30, human: 0 },
];

const args = process.argv.slice(2);
const check = args.includes('--check');
const only = args.filter((a) => !a.startsWith('--'));
const sets = (only.length ? only : readdirSync(SAMPLES).filter((d) => statSync(join(SAMPLES, d)).isDirectory())).sort();

const run = (set) =>
  new Promise((resolve, reject) => {
    let out = '';
    const p = spawn('node', [CLI, join(SAMPLES, set), '--json'], { stdio: ['ignore', 'pipe', 'ignore'] });
    p.stdout.on('data', (d) => (out += d));
    p.on('close', () => {
      try {
        resolve(JSON.parse(out));
      } catch (e) {
        reject(new Error(`${set}: the check gave no JSON`));
      }
    });
  });

if (!existsSync(CLI)) execFileSync('node', [join(ROOT, 'scripts/build-cli.mjs'), CLI], { stdio: 'inherit' });
const results = await Promise.all(sets.map(async (set) => ({ set, ...(await run(set)) })));

const read = (set) => {
  const p = join(CORPUS, 'verdicts', `${set}.json`);
  return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : { set, verdicts: {}, misses: [] };
};

// Per check: what each set found and how it was reviewed.
const checks = new Map();
const stat = (rule, set) => {
  if (!checks.has(rule)) checks.set(rule, new Map());
  const m = checks.get(rule);
  if (!m.has(set)) m.set(set, { found: 0, reviewed: 0, right: 0, misreading: 0, depends: 0, human: 0, misses: 0 });
  return m.get(set);
};
const regressions = [];
const fixed = [];
const setRows = [];
mkdirSync(join(CORPUS, 'queue'), { recursive: true });

for (const r of results) {
  const record = read(r.set);
  const found = new Map();
  for (const f of r.findings) found.set(keyOf(f.rule, f.line), f);
  // Each check's lines now, with the tokens each names (grouped places written out).
  const lines = new Map();
  for (const [key, f] of [...found].sort(([a], [b]) => a.localeCompare(b))) lines.set(f.rule, [...(lines.get(f.rule) ?? []), { key, f, places: placesOf(f.line) }]);
  /**
   * Whether a reviewed finding is still found: the same check naming the same tokens, however the
   * report now groups or words them. A pair, a group of siblings or a scale is found together, on
   * one line; tokens flagged one by one may now be listed across several.
   */
  const stillFound = (vkey) => {
    if (found.has(vkey)) return true;
    const rule = vkey.split(' · ')[0];
    const xs = lines.get(rule) ?? [];
    const ids = idsOfKey(vkey);
    if (!ids.length) {
      const file = fileOfKey(vkey);
      return file ? xs.some((x) => x.f.line.includes(file)) : false;
    }
    // A key reported everywhere in a file is summed up as “every “$schema” key” in that file.
    const file = fileOfKey(vkey);
    const tails = new Set(ids.map((id) => id.split('.').at(-1)));
    if (file && tails.size === 1 && xs.some((x) => x.f.line.includes(file) && x.f.line.includes(`every “${[...tails][0]}” key`))) return true;
    return /^(contrast|cvd|scale|type)-/.test(rule) ? xs.some((x) => ids.every((id) => x.places.has(id))) : ids.every((id) => xs.some((x) => x.places.has(id)));
  };
  const matched = Object.entries(record.verdicts).filter(([k]) => stillFound(k));
  // What the matched verdicts cover, so a regrouped line they already judged isn't queued again.
  const covered = new Map();
  const coveredFiles = new Set();
  for (const [k] of matched) {
    const rule = k.split(' · ')[0];
    const ids = idsOfKey(k);
    if (!covered.has(rule)) covered.set(rule, new Set());
    for (const id of ids) covered.get(rule).add(id);
    if (fileOfKey(k)) coveredFiles.add(`${rule} ${fileOfKey(k)}`);
  }
  const judged = (x) =>
    !!record.verdicts[x.key] || (x.places.size ? [...x.places].every((id) => covered.get(x.f.rule)?.has(id)) : [...coveredFiles].some((c) => c.startsWith(`${x.f.rule} `) && x.f.line.includes(c.slice(x.f.rule.length + 1))));
  const queue = [];
  for (const [rule, xs] of lines) {
    stat(rule, r.set).found = xs.length;
    for (const x of xs.slice(0, SAMPLE)) if (!judged(x)) queue.push({ key: x.key, rule, line: x.f.line });
  }
  for (const [k, v] of matched) {
    const s = stat(k.split(' · ')[0], r.set);
    s.reviewed++;
    s[v.verdict]++;
    if (v.by === 'human') s.human++;
  }
  for (const m of record.misses ?? []) stat(m.rule, r.set).misses++;
  // Verdicts whose finding is gone: a misreading fixed, or something right lost.
  for (const [key, v] of Object.entries(record.verdicts)) {
    if (stillFound(key)) continue;
    (v.verdict === 'right' ? regressions : fixed).push({ set: r.set, key, verdict: v.verdict });
  }
  writeFileSync(join(CORPUS, 'queue', `${r.set}.json`), JSON.stringify({ set: r.set, build: r.build, waiting: queue }, null, 2) + '\n');
  setRows.push({ set: r.set, findings: found.size, reviewed: matched.length, waiting: queue.length });
}

const pct = (x) => (x === undefined ? '–' : `${Math.round(x * 100)}%`);
const grades = [...checks].map(([rule, bySet]) => {
  const rows = [...bySet.values()];
  const decided = [...bySet].filter(([, s]) => s.right + s.misreading > 0);
  // Precision per system, then averaged: each design system counts once, whatever its size.
  const precision = decided.length ? decided.reduce((n, [, s]) => n + s.right / (s.right + s.misreading), 0) / decided.length : undefined;
  const sum = (k) => rows.reduce((n, s) => n + s[k], 0);
  const reviewed = sum('reviewed');
  const g = {
    rule,
    systems: decided.length,
    foundIn: rows.filter((s) => s.found).length,
    found: sum('found'),
    reviewed,
    right: sum('right'),
    misreading: sum('misreading'),
    depends: sum('depends'),
    contested: reviewed ? sum('depends') / reviewed : undefined,
    human: reviewed ? sum('human') / reviewed : undefined,
    misses: sum('misses'),
    precision,
  };
  const met = GRADES.find((x) => g.systems >= x.systems && (precision ?? 0) >= x.precision && reviewed >= x.reviewed && (g.human ?? 0) >= x.human && (x.grade !== 'Stable' || !g.misses));
  g.grade = met ? met.grade : 'Experimental';
  return g;
});
grades.sort((a, b) => b.reviewed - a.reviewed || b.found - a.found || a.rule.localeCompare(b.rule));

// Economy: how many checks DTsanity needs for the systems it covers. It should flatten as systems grow.
const ruleCount = (readFileSync(join(ROOT, 'src/policy/rules.ts'), 'utf8').match(/^\s*rule\('/gm) ?? []).length;
const build = results[0]?.build ?? 'unknown';

const report = { build, systems: sets.length, checks: ruleCount, grades, sets: setRows, regressions, fixed };
writeFileSync(join(CORPUS, 'report.json'), JSON.stringify(report, null, 2) + '\n');

const md = [
  '# DTsanity maturity report',
  '',
  `Generated by \`node scripts/corpus.mjs\` from build ${build}. Don't edit by hand; see [README.md](README.md) for how the score works.`,
  '',
  `**${sets.length} design systems · ${ruleCount} checks · ${grades.reduce((n, g) => n + g.reviewed, 0)} reviewed findings**`,
  '',
  regressions.length ? `## Regressions (${regressions.length})\n\nFindings reviewed as right that the check no longer finds:\n\n${regressions.map((x) => `- ${x.set}: ${x.key}`).join('\n')}\n` : '',
  '## Checks',
  '',
  'Precision is how often a check is right when it speaks, per design system, then averaged. Contested is the share reviewed as “depends”.',
  '',
  '| Check | Grade | Precision | Systems reviewed | Found in | Reviewed (right / misreading / depends) | Contested | Misses |',
  '|---|---|---|---|---|---|---|---|',
  ...grades.map((g) => `| ${g.rule} | ${g.grade} | ${pct(g.precision)} | ${g.systems} | ${g.foundIn} | ${g.reviewed} (${g.right} / ${g.misreading} / ${g.depends}) | ${pct(g.contested)} | ${g.misses} |`),
  '',
  '## Systems',
  '',
  '| System | Findings | Reviewed | Waiting in its sample |',
  '|---|---|---|---|',
  ...setRows.map((s) => `| ${s.set} | ${s.findings} | ${s.reviewed} | ${s.waiting} |`),
  '',
  fixed.length ? `## Gone since reviewed (${fixed.length})\n\nFindings reviewed as misreading or depends that are no longer found:\n\n${fixed.map((x) => `- ${x.set} (${x.verdict}): ${x.key}`).join('\n')}\n` : '',
]
  .filter((l, i, all) => l !== '' || all[i - 1] !== '')
  .join('\n');
writeFileSync(join(CORPUS, 'report.md'), md.trimEnd() + '\n');

console.log(`${sets.length} systems, ${grades.length} checks with findings, ${setRows.reduce((n, s) => n + s.waiting, 0)} findings waiting for a verdict${regressions.length ? `, ${regressions.length} regressions` : ''}.`);
if (check && regressions.length) process.exitCode = 1;
