// npm run wide -- discover [--pages n]   find npm packages with design token files: wide/candidates.md
// npm run wide -- fetch [name …]         download the sources in wide/sources.json into wide/sets/<name>/
// npm run wide -- run [name …]           check every fetched set: wide/report.md
//
// The wide set: many token libraries, checked for breadth rather than reviewed one by one.
// It complements samples/ and corpus/ (exact results and reviewed verdicts) by asking only
// what holds without review: the check runs, it reads tokens, and no rule fires on an
// unusually large share of a set, which most often means a misreading worth a look.
//
// Everything lives in wide/, which git ignores: the source list, the files, the reports.
// Nothing from it is committed or shared.
//
// wide/sources.json lists the sources, each one of:
//   { "name": "cedar", "npm": "@rei/cdr-tokens", "path": "dist/docsite/json" }
//   { "name": "sd-examples", "github": "style-dictionary/style-dictionary", "ref": "main", "path": "examples" }
// "path" keeps only the files under that folder (default: the whole package or repo).
// Only permissively licensed sources are fetched (MIT, Apache-2.0, BSD, ISC, MPL-2.0, CC0,
// Unlicense). "localOnly": true fetches another one anyway, for checking on this machine only;
// its SOURCE.md says so. Downloads are only unpacked and read: no package script is ever run.
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const WIDE = join(ROOT, 'wide');
const SETS = join(WIDE, 'sets');
const SOURCES = join(WIDE, 'sources.json');
const CLI = join(ROOT, 'dist-cli', 'dtsanity-check.mjs');
const UA = { 'User-Agent': 'dtsanity-wide-check' };

const PERMISSIVE = /^(MIT|ISC|0BSD|Apache-2\.0|BSD-[23]-Clause|MPL-2\.0|CC0-1\.0|Unlicense)$/i;
/** JSON that isn't tokens: package and tool configuration, schemas, translations, icon manifests. */
const NOT_TOKENS = /(^|\/)(package(-lock)?|tsconfig[^/]*|jsconfig|composer|bower|lerna|nx|turbo|project|angular|\.?eslintrc|\.?prettierrc|\.?babelrc|renovate|vercel|firebase|manifest|custom-elements|selection)\.json5?$|\.schema\.json$|(^|\/)(node_modules|\.github|\.vscode|locales?|i18n|__snapshots__)\//i;
/** Past these, a file or a set is more than a token library and is skipped. */
const MAX_FILE = 5 * 1024 * 1024;
const MAX_SET = 60 * 1024 * 1024;

const [command = 'help', ...rest] = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = rest.indexOf(name);
  return i >= 0 ? rest[i + 1] : fallback;
};
const names = rest.filter((a, i) => !a.startsWith('--') && !rest[i - 1]?.startsWith('--'));

const getJson = async (url) => {
  const r = await fetch(url, { headers: UA });
  if (!r.ok) throw new Error(`${r.status} for ${url}`);
  return r.json();
};
const download = async (url, to) => {
  const r = await fetch(url, { headers: UA });
  if (!r.ok) throw new Error(`${r.status} for ${url}`);
  writeFileSync(to, Buffer.from(await r.arrayBuffer()));
};
const sources = () => {
  if (!existsSync(SOURCES)) {
    console.error(`No source list. Create ${relative(ROOT, SOURCES)}: see the top of scripts/wide.mjs.`);
    process.exit(2);
  }
  const list = JSON.parse(readFileSync(SOURCES, 'utf8'));
  return names.length ? list.filter((s) => names.includes(s.name)) : list;
};
const walk = (d) => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
/** A license file's SPDX id, from its first lines. */
const spdxOf = (text) => {
  const head = text.slice(0, 600);
  if (/MIT License|Permission is hereby granted, free of charge/i.test(text)) return 'MIT';
  if (/Apache License,?\s+Version 2\.0/i.test(head)) return 'Apache-2.0';
  if (/Mozilla Public License,?\s+(v(ersion)?\.?\s*)?2\.0/i.test(head)) return 'MPL-2.0';
  if (/ISC License/i.test(head) || /Permission to use, copy, modify, and\/or distribute/i.test(text)) return 'ISC';
  if (/Redistribution and use in source and binary forms/i.test(text)) return /Neither the name/i.test(text) ? 'BSD-3-Clause' : 'BSD-2-Clause';
  if (/CC0|Creative Commons Zero/i.test(head)) return 'CC0-1.0';
  if (/This is free and unencumbered software/i.test(head)) return 'Unlicense';
  return undefined;
};

/** Download one source into a fresh folder: its unpacked files, its license and its version. */
async function unpack(src) {
  const tmp = mkdtempSync(join(tmpdir(), 'dtsanity-wide-'));
  const archive = join(tmp, 'archive.tgz');
  const out = join(tmp, 'x');
  mkdirSync(out);
  let license, version, url;
  if (src.npm) {
    const meta = await getJson(`https://registry.npmjs.org/${src.npm.replace('/', '%2F')}/${src.version ?? 'latest'}`);
    ({ version } = meta);
    license = typeof meta.license === 'string' ? meta.license : meta.license?.type;
    url = `https://www.npmjs.com/package/${src.npm}/v/${version}`;
    await download(meta.dist.tarball, archive);
  } else if (src.github) {
    const ref = src.ref ?? (await getJson(`https://api.github.com/repos/${src.github}`)).default_branch;
    version = ref;
    url = `https://github.com/${src.github}/tree/${ref}${src.path ? `/${src.path}` : ''}`;
    await download(`https://codeload.github.com/${src.github}/tar.gz/${ref}`, archive);
  } else throw new Error('needs "npm" or "github"');
  // Unpacked and read only: no install, no scripts. One top folder in either archive: drop it.
  execFileSync('tar', ['-xzf', archive, '-C', out, '--strip-components=1', '--no-same-owner', '--no-same-permissions']);
  const licenseFile = readdirSync(out).find((n) => /^(licen[cs]e|copying)(\.(md|txt))?$/i.test(n));
  const fromFile = licenseFile ? spdxOf(readFileSync(join(out, licenseFile), 'utf8')) : undefined;
  if (!license || /SEE LICEN[CS]E/i.test(license)) license = fromFile ?? license;
  return { tmp, out, license, licenseFile, version, url };
}

async function fetchAll() {
  mkdirSync(SETS, { recursive: true });
  for (const src of sources()) {
    let got;
    try {
      got = await unpack(src);
      const ok = got.license && PERMISSIVE.test(got.license);
      if (!ok && !src.localOnly) {
        console.log(`${src.name}: skipped, license ${got.license ?? 'unknown'} isn't permissive (add "localOnly": true to check it on this machine only)`);
        continue;
      }
      const base = src.path ? join(got.out, src.path) : got.out;
      if (!existsSync(base)) throw new Error(`no ${src.path} in it`);
      const files = walk(base).filter((f) => /\.json[5c]?$/i.test(f) && !NOT_TOKENS.test(relative(base, f)) && statSync(f).size <= MAX_FILE);
      const size = files.reduce((n, f) => n + statSync(f).size, 0);
      if (!files.length) throw new Error('no JSON files');
      if (size > MAX_SET) throw new Error(`${Math.round(size / 1e6)} MB of JSON: narrow it with "path"`);
      const dir = join(SETS, src.name);
      rmSync(dir, { recursive: true, force: true });
      for (const f of files) cpSync(f, join(dir, relative(base, f)));
      if (got.licenseFile) cpSync(join(got.out, got.licenseFile), join(dir, '.source', got.licenseFile));
      const note = [
        `# ${src.name}`,
        '',
        `- Source: ${got.url}`,
        `- Version: ${got.version}`,
        `- License: ${got.license ?? 'unknown'}${ok ? '' : ' (not permissive: for checking on this machine only, never shared)'}`,
        `- Fetched: ${new Date().toISOString().slice(0, 10)}`,
        `- Files: ${files.length} JSON files${src.path ? ` under ${src.path}` : ''}`,
        '',
        'Belongs to its owners, under its own license. Kept in wide/, which git ignores.',
      ];
      // In a folder starting with ".", which the check skips.
      mkdirSync(join(dir, '.source'), { recursive: true });
      writeFileSync(join(dir, '.source', 'SOURCE.md'), `${note.join('\n')}\n`);
      console.log(`${src.name}: ${files.length} files, ${got.license}${ok ? '' : ', local only'}`);
    } catch (e) {
      console.log(`${src.name}: not fetched, ${e.message}`);
    } finally {
      if (got) rmSync(got.tmp, { recursive: true, force: true });
    }
  }
}

/** npm's search for design token packages, kept when they're permissive and ship token files. */
async function discover() {
  const pages = Number(flag('--pages', 2));
  const known = new Set(existsSync(SOURCES) ? JSON.parse(readFileSync(SOURCES, 'utf8')).map((s) => s.npm).filter(Boolean) : []);
  const seen = new Map();
  for (const text of ['keywords:design-tokens', 'keywords:tokens design system', 'design tokens json']) {
    for (let page = 0; page < pages; page++) {
      const r = await getJson(`https://registry.npmjs.org/-/v1/search?text=${encodeURIComponent(text)}&size=250&from=${page * 250}`);
      for (const o of r.objects) if (!seen.has(o.package.name)) seen.set(o.package.name, o);
      if (r.objects.length < 250) break;
    }
  }
  const rows = [];
  const list = [...seen.values()].sort((a, b) => (b.downloads?.monthly ?? 0) - (a.downloads?.monthly ?? 0) || b.score.final - a.score.final);
  console.log(`${list.length} packages found; looking inside them…`);
  let i = 0;
  const one = async (o) => {
    const p = o.package;
    const license = p.license ?? '';
    if (!PERMISSIVE.test(license) || known.has(p.name)) return;
    try {
      const meta = await getJson(`https://data.jsdelivr.com/v1/packages/npm/${p.name}@${p.version}?structure=flat`);
      const files = meta.files.map((f) => f.name.slice(1)).filter((f) => /\.json[5c]?$/i.test(f) && !NOT_TOKENS.test(f));
      if (!files.length) return;
      // A look at the first few: DTCG ($value), or the older value/type shapes.
      let kind = '';
      for (const f of files.slice(0, 3)) {
        const t = await (await fetch(`https://cdn.jsdelivr.net/npm/${p.name}@${p.version}/${f}`, { headers: UA })).text();
        if (/"\$value"\s*:/.test(t)) kind = 'DTCG';
        else if (!kind && /"value"\s*:/.test(t) && /"type"\s*:/.test(t)) kind = 'legacy';
      }
      if (kind) rows.push({ name: p.name, version: p.version, license, files: files.length, kind, folder: commonFolder(files) });
    } catch {
      /* Not listed on jsDelivr: skipped. */
    }
  };
  const queue = [...list];
  await Promise.all(Array.from({ length: 6 }, async () => { for (let o; (o = queue.shift()); ) { await one(o); if (++i % 50 === 0) console.log(`  ${i}/${list.length}`); } }));
  mkdirSync(WIDE, { recursive: true });
  const md = [
    '# Candidates for the wide set',
    '',
    `npm packages with token files in JSON and a permissive license, not yet in sources.json. Found ${new Date().toISOString().slice(0, 10)}. Add the ones worth checking to wide/sources.json, then \`npm run wide -- fetch\`.`,
    '',
    '| Package | License | Format | JSON files | Suggested entry |',
    '|---|---|---|---|---|',
    ...rows.map((r) => `| ${r.name} | ${r.license} | ${r.kind} | ${r.files} | \`${JSON.stringify({ name: r.name.replace(/^@/, '').replace(/\//g, '-'), npm: r.name, ...(r.folder ? { path: r.folder } : {}) })}\` |`),
  ];
  writeFileSync(join(WIDE, 'candidates.md'), `${md.join('\n')}\n`);
  console.log(`${rows.length} candidates: wide/candidates.md`);
}
/** The deepest folder every file is in, to fetch only that. */
const commonFolder = (files) => {
  const parts = files.map((f) => f.split('/').slice(0, -1));
  const first = parts[0] ?? [];
  let n = 0;
  while (n < first.length && parts.every((p) => p[n] === first[n])) n++;
  return first.slice(0, n).join('/');
};

/** Check every fetched set, a few at a time, and flag what needs a look. */
async function runAll() {
  if (!existsSync(CLI)) execFileSync('node', [join(ROOT, 'scripts/build-cli.mjs')], { cwd: ROOT, stdio: 'inherit' });
  const sets = existsSync(SETS) ? readdirSync(SETS).filter((d) => statSync(join(SETS, d)).isDirectory() && (!names.length || names.includes(d))).sort() : [];
  if (!sets.length) {
    console.error('No sets fetched yet: npm run wide -- fetch');
    process.exit(2);
  }
  const check = (set) =>
    new Promise((resolve) => {
      const start = Date.now();
      let out = '';
      let err = '';
      const p = spawn('node', [CLI, 'report', join(SETS, set), '--json'], { stdio: ['ignore', 'pipe', 'pipe'] });
      p.stdout.on('data', (d) => (out += d));
      p.stderr.on('data', (d) => (err += d));
      const timer = setTimeout(() => p.kill(), 5 * 60 * 1000);
      p.on('close', (code) => {
        clearTimeout(timer);
        let r;
        try {
          r = JSON.parse(out);
        } catch {
          /* No report: told below. */
        }
        resolve({ set, code, err: err.trim(), r, ms: Date.now() - start });
      });
    });
  const results = [];
  const queue = [...sets];
  await Promise.all(Array.from({ length: 4 }, async () => { for (let s; (s = queue.shift()); ) { results.push(await check(s)); process.stdout.write('.'); } }));
  console.log('');
  results.sort((a, b) => a.set.localeCompare(b.set));
  const rows = results.map(({ set, code, err, r, ms }) => {
    const flags = [];
    if (code === 2) flags.push(`not checked: ${err.split('\n')[0].replace(/^dtsanity: /, '')}`);
    else if (!r) flags.push(`failed (exit ${code ?? 'timeout'}): ${err.split('\n').find((l) => /Error/.test(l)) ?? err.split('\n')[0] ?? ''}`);
    const byRule = new Map();
    for (const f of r?.findings ?? []) byRule.set(f.rule, (byRule.get(f.rule) ?? 0) + (f.n ?? 1));
    if (r) {
      if (!r.tokens) flags.push('no tokens read');
      const unread = byRule.get('unreadable-file');
      if (unread) flags.push(`${unread} unreadable files`);
      // A rule on more than half of a set's tokens is more often a misreading than a finding.
      for (const [rule, n] of byRule) if (r.tokens >= 20 && n / r.tokens > 0.5 && rule !== 'unreadable-file') flags.push(`${rule} on ${Math.round((100 * n) / r.tokens)}% of tokens`);
      if (ms > 60_000) flags.push(`slow: ${Math.round(ms / 1000)} s`);
    }
    const top = [...byRule].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, n]) => `${k} ${n}`).join(', ');
    return { set, files: r?.files ?? '', tokens: r?.tokens ?? '', count: r?.count ?? '', more: r?.more ?? '', top, flags, seconds: Math.round(ms / 100) / 10 };
  });
  const flagged = rows.filter((x) => x.flags.length);
  const md = [
    '# Wide set: the check on every fetched library',
    '',
    `${rows.length} sets, ${flagged.length} flagged. Run ${new Date().toISOString().slice(0, 16).replace('T', ' ')} with DTsanity ${execFileSync('node', [CLI, '--version']).toString().trim()}.`,
    '',
    'Flagged sets are worth a look: a failure, nothing read, or a rule on more than half of the tokens, which most often means DTsanity misread the set.',
    '',
    '## Flagged',
    '',
    ...(flagged.length ? flagged.map((x) => `- **${x.set}**: ${x.flags.join('; ')}`) : ['None.']),
    '',
    '## Every set',
    '',
    '| Set | Files | Tokens | Findings | Notes | Most found | Seconds |',
    '|---|---|---|---|---|---|---|',
    ...rows.map((x) => `| ${x.set} | ${x.files} | ${x.tokens} | ${x.count} | ${x.more} | ${x.top} | ${x.seconds} |`),
  ];
  writeFileSync(join(WIDE, 'report.md'), `${md.join('\n')}\n`);
  writeFileSync(join(WIDE, 'report.json'), `${JSON.stringify(rows, null, 2)}\n`);
  console.log(`${rows.length} sets checked, ${flagged.length} flagged: wide/report.md`);
  for (const x of flagged) console.log(`  ${x.set}: ${x.flags.join('; ')}`);
}

if (command === 'fetch') await fetchAll();
else if (command === 'discover') await discover();
else if (command === 'run') await runAll();
else {
  console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\nimport ')[0].replace(/^\/\/ ?/gm, ''));
  process.exit(command === 'help' ? 0 : 2);
}
