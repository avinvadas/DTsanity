import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { fixPrompt } from '../src/io/prompt';
import { addFiles, clearAll, store, updateSettings } from '../src/state/app';
import { parse, SAMPLES, SETTINGS, setTexts } from './oracle/samples';

/**
 * The offline check (src/cli/check.ts, bundled by scripts/build-cli.mjs) prints the report a
 * fresh DTsanity tab gives, so an assistant, a script or a team can check its own changes
 * without the page and without sending anything anywhere.
 */

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'dtsanity-cli-'));
const cli = join(dir, 'check.mjs');
// CI: nobody to look, so no browser opens. The originals fix saves stay out of the user's own folder.
const home = join(dir, 'home');
const run = (...args: string[]) => spawnSync('node', [cli, ...args], { encoding: 'utf8', env: { ...process.env, CI: '1', DTSANITY_HOME: home } });
const stamp = (text: string) => text.replace(/^Checked with: DTsanity build [^,]+,/m, 'Checked with: DTsanity build X,').trimEnd();

// Each test starts the tool, some several times: on a busy computer that takes longer than the usual 5 seconds.
vi.setConfig({ testTimeout: 30_000 });

beforeAll(() => {
  execFileSync('node', [join(ROOT, 'scripts/build-cli.mjs'), cli], { cwd: ROOT, stdio: 'ignore' });
}, 60_000);

describe('offline check', () => {
  it('prints the same report as the page for the same files', () => {
    clearAll();
    updateSettings(SETTINGS);
    addFiles(parse(setTexts('backpack')));
    // The offline check keeps every place on its line, as the page does with no places file.
    const page = fixPrompt(store.get(), undefined, { appendix: false }).text;
    const r = run('report', join(SAMPLES, 'backpack'));
    expect(stamp(r.stdout)).toBe(stamp(page));
    // Findings left: a failing exit, for scripts and CI.
    expect(r.status).toBe(1);
  });

  it('says its build and that it ran offline', () => {
    expect(run('report', join(SAMPLES, 'backpack')).stdout).toMatch(/^Checked with: DTsanity build \S+ \(offline check\)/m);
  });

  it('suggests commands that run the same version: @latest when npx fetched it, the installed copy otherwise', async () => {
    const npxDir = join(dir, '_npx', 'abc');
    mkdirSync(npxDir, { recursive: true });
    const fetched = join(npxDir, 'dtsanity.mjs');
    const installed = join(dir, 'dtsanity.mjs');
    for (const outfile of [fetched, installed]) {
      await build({
        entryPoints: [join(ROOT, 'src/cli/check.ts')],
        bundle: true,
        platform: 'node',
        format: 'esm',
        outfile,
        define: { __VERSION__: '"test"', __PACKAGE__: '"@avinvadas/dtsanity"' },
        logLevel: 'error',
      });
    }
    const suggested = (file: string, command: string) => {
      const r = spawnSync('node', [file, join(SAMPLES, 'backpack')], { encoding: 'utf8', env: { ...process.env, npm_command: command } });
      return r.stdout.split('What next')[1]!.split('\n').filter((l) => /^ {4}\S/.test(l));
    };
    const byNpx = suggested(fetched, 'exec');
    expect(byNpx.length).toBeGreaterThan(1);
    for (const line of byNpx) expect(line).toMatch(/^ {4}npx @avinvadas\/dtsanity@latest /);
    for (const line of suggested(installed, 'exec')) expect(line).toMatch(/^ {4}npx --no -- dtsanity /);
    for (const line of suggested(installed, '')) expect(line).toMatch(/^ {4}dtsanity /);
    expect(spawnSync('node', [installed, '--help'], { encoding: 'utf8' }).stdout).toContain('Install it first: "npm install --save-dev @avinvadas/dtsanity"');
  });

  it('counts by rule with --summary', () => {
    expect(run(join(SAMPLES, 'backpack'), '--summary').stdout).toMatch(/^142 counted \+ \d+ others\nlegacy-conversion \d+/);
  });

  it('reports a file that is not JSON as a finding, and passes a clean folder', () => {
    const bad = mkdtempSync(join(tmpdir(), 'dtsanity-bad-'));
    writeFileSync(join(bad, 'x.json'), '{"a": {');
    expect(run(bad, '--summary').stdout).toContain('unreadable-file 1');
    const ok = mkdtempSync(join(tmpdir(), 'dtsanity-ok-'));
    writeFileSync(join(ok, 'tokens.json'), JSON.stringify({ space: { $type: 'dimension', sm: { $value: { value: 4, unit: 'px' } } } }));
    const r = run(ok, '--summary');
    expect(r.stdout).toMatch(/^0 counted/);
    expect(r.status).toBe(0);
  });

  it('takes its settings from a configuration file: --config, or dtsanity.config.json in the folder', () => {
    const contrast = (out: string) => Number(out.match(/^contrast-text (\d+)$/m)?.[1] ?? 0);
    const plain = run(join(SAMPLES, 'backpack'), '--summary').stdout;
    expect(contrast(plain)).toBeGreaterThan(0);
    // A check turned off in the configuration isn't reported.
    const cfg = join(mkdtempSync(join(tmpdir(), 'dtsanity-cfg-')), 'team.json');
    writeFileSync(cfg, JSON.stringify({ policy: { 'contrast-text': 'off' } }));
    expect(contrast(run(join(SAMPLES, 'backpack'), '--summary', '--config', cfg).stdout)).toBe(0);
    // Beside the tokens, it is found on its own, and isn't read as a token file.
    const folder = mkdtempSync(join(tmpdir(), 'dtsanity-folder-'));
    writeFileSync(join(folder, 'tokens.json'), JSON.stringify({ space: { $type: 'dimension', sm: { $value: { value: 4, unit: 'px' } } } }));
    writeFileSync(join(folder, 'dtsanity.config.json'), JSON.stringify({ acceptLegacy: false }));
    expect(run(folder, '--summary').stdout).toMatch(/^0 counted \+ 0 others/);
  });

  it('says how to use it, its version, and why it cannot run', () => {
    const help = run('--help');
    expect(help.stdout).toMatch(/^  dtsanity report \[part\] \[folder\] /m);
    expect(help.status).toBe(0);
    expect(run('--version').stdout).toMatch(/\(offline check\)/);
    const missing = run(join(dir, 'no-such-folder'));
    expect([missing.status, missing.stderr]).toEqual([2, expect.stringMatching(/^dtsanity: no folder at /)]);
    expect(run(join(SAMPLES, 'backpack'), '--sumary').status).toBe(2);
  });

  it('skips node_modules and hidden folders, so it can run on a whole project', () => {
    const project = mkdtempSync(join(tmpdir(), 'dtsanity-project-'));
    writeFileSync(join(project, 'tokens.json'), JSON.stringify({ space: { $type: 'dimension', sm: { $value: { value: 4, unit: 'px' } } } }));
    for (const d of ['node_modules', '.cache']) {
      mkdirSync(join(project, d));
      writeFileSync(join(project, d, 'x.json'), '{"a": {');
    }
    expect(spawnSync('node', [cli, '--summary'], { cwd: project, encoding: 'utf8' }).stdout).toMatch(/^0 counted \+ 0 others/);
  });

  it('fails, not passes, on a folder with no token files', () => {
    // A project root with other JSON: read, but nothing to check.
    const project = mkdtempSync(join(tmpdir(), 'dtsanity-none-'));
    writeFileSync(join(project, 'package.json'), JSON.stringify({ name: 'app', version: '1.0.0' }));
    const r = run(project);
    expect(r.status).toBe(2);
    expect(r.stdout).not.toContain('Nothing found');
    expect(r.stderr).toMatch(/no design tokens in .+: 1 JSON file read, not a token file/);
    // An empty folder, for every command.
    const empty = mkdtempSync(join(tmpdir(), 'dtsanity-empty-'));
    for (const c of [[], ['report'], ['fix']]) {
      const e = run(...c, empty);
      expect(e.status).toBe(2);
      expect(e.stderr).toMatch(/no token files in .+: no \.json, \.json5 or \.jsonc files/);
    }
  });

  it('names the folder in plain words when it is given as dots', () => {
    const at = (arg: string) => spawnSync('node', [cli, arg], { cwd: join(SAMPLES, 'backpack'), encoding: 'utf8' }).stdout.split('\n')[0];
    expect(at('.')).toBe('DTsanity checked this folder.');
  });

  it('sums up by part, with what can be done next, by default', () => {
    const r = run(join(SAMPLES, 'backpack'));
    expect(r.stdout).toMatch(/^142 findings · 26 notes · 60 safe fixes$/m);
    // Each part, then its rules: severity first, then the most places.
    expect(r.stdout).toMatch(/^DTCG format — 136 findings · 60 safe fixes\n  ✖ alert {4}75  Missing type\n  ✖ alert {4}48  Unknown type/m);
    expect(r.stdout).toMatch(/^Color contrast — 3 findings\n  ✖ alert {5}3  Low text contrast$/m);
    expect(r.stdout).toMatch(/^Tier references — 26 notes\n  ● note {5}26  Hard-coded value$/m);
    // Color helps a person at a terminal; piped (an agent, a file, CI), the words are the same and plain.
    expect(r.stdout).not.toContain('\x1b[');
    const tty = spawnSync('node', [cli, join(SAMPLES, 'backpack')], { encoding: 'utf8', env: { ...process.env, FORCE_COLOR: '1' } }).stdout;
    expect(tty).toContain('\x1b[31m✖ alert');
    expect(tty.replace(/\x1b\[\d+m/g, '')).toBe(r.stdout);
    expect(r.stdout).toContain(`writes only after your yes:\n    dtsanity fix ${join(SAMPLES, 'backpack')}\n`);
    // A legacy file the fixes touch is rewritten whole: said before anything is run.
    expect(r.stdout).toMatch(/^▲ fix rewrites base\.raw\.json in the DTCG format, whole\./m);
    expect(run(join(SAMPLES, 'primer')).stdout).not.toContain('fix rewrites');
    expect(r.status).toBe(1);
  });

  it('reports one part, as its section of the page holds it', () => {
    const out = run('report', 'contrast', join(SAMPLES, 'backpack')).stdout;
    expect(out).toContain('[contrast-text] (3)');
    expect(out).not.toContain('[cvd-pair]');
    expect(out).not.toContain('[missing-type]');
    expect(run('report', 'vision', join(SAMPLES, 'backpack')).stdout).toMatch(/\[cvd-pair\] \(1\)[\s\S]*\[cvd-siblings\] \(2\)/);
  });

  it('applies the safe fixes only when asked, and says what the next run will', () => {
    const copy = mkdtempSync(join(tmpdir(), 'dtsanity-fix-'));
    cpSync(join(SAMPLES, 'backpack'), copy, { recursive: true });
    const file = join(copy, 'base.raw.json');
    const before = readFileSync(file, 'utf8');
    const dry = run('fix', '--dry-run', copy);
    // In this order: what was found, what stays, what would be fixed, and how to go back.
    expect(dry.stdout).toMatch(/^DTsanity checked .*Nothing has been changed\.\n\nWhat DTsanity found: 142 findings\n[\s\S]*\nWhat stays unfixed: \d+ findings\n[\s\S]*Low text contrast\n[\s\S]*\nWhat would be fixed: 60 safe fixes, in 1 file\n[\s\S]*\n {4}base\.raw\.json \(rewritten whole, in the DTCG format\)\n[\s\S]*\nTo go back: .*dtsanity undo /);
    expect(readFileSync(file, 'utf8')).toBe(before);
    // A part without safe fixes says so, and writes nothing.
    expect(run('fix', 'contrast', copy).stdout).toMatch(/^Color contrast has no safe fixes/);
    expect(readFileSync(file, 'utf8')).toBe(before);
    // Where nobody can be asked, it says how to go on once someone agreed, and writes nothing.
    const unasked = run('fix', copy);
    expect(unasked.stdout).toMatch(/^What would be fixed: 60 safe fixes, in 1 file$/m);
    expect(unasked.stdout).toMatch(/Nothing was written\. Nobody could be asked here\. Once a person has agreed: .*fix --yes/);
    expect(unasked.status).toBe(1);
    expect(readFileSync(file, 'utf8')).toBe(before);
    expect(run('fix', '--yes', '--dry-run', copy).status).toBe(2);
    expect(run('report', '--yes', copy).status).toBe(2);
    const fixed = run('fix', '--yes', copy);
    expect(fixed.stdout).toMatch(/^What is fixed: 60 safe fixes, in 1 file$/m);
    expect(readFileSync(file, 'utf8')).not.toBe(before);
    const after = (t: string) => t.slice(t.search(/^\d[\d,]* findings/m));
    expect(after(fixed.stdout)).toBe(after(run(copy).stdout));
    // What was said to stay is what the next check finds.
    expect(run(copy).stdout).toMatch(new RegExp(`^${/What stays unfixed: (\d+) findings/.exec(dry.stdout)![1]} findings`, 'm'));
  });

  describe('undo', () => {
    /** A file with one safe fix in it. */
    const old = (name: string) => `{"${name}":{"$type":"color","$value":"#FFF"}}`;
    const set = (files: Record<string, string | Buffer>) => {
      const at = mkdtempSync(join(tmpdir(), 'dtsanity-undo-'));
      mkdirSync(join(at, 'sub'));
      for (const [name, text] of Object.entries(files)) writeFileSync(join(at, name), text);
      return at;
    };

    it('puts every file back byte for byte, one fix at a time', () => {
      // A byte order mark, Windows line endings and a name in a subfolder all come back.
      const first = Buffer.from(`\ufeff${old('one')}\r\n`);
      const at = set({ 'one.json': first, 'sub/two.json': old('two'), 'other.json': '{"name":"not tokens"}' });
      const one = () => readFileSync(join(at, 'one.json'));
      expect(run('undo', at).status).toBe(2);
      expect(run('fix', '--yes', at).stdout).toContain(`dtsanity undo ${at}`);
      expect(one().equals(first)).toBe(false);
      const fixedOnce = one();
      writeFileSync(join(at, 'three.json'), old('three'));
      run('fix', '--yes', at);
      expect(run('undo', at).stdout).toContain('three.json');
      expect(readFileSync(join(at, 'three.json'), 'utf8')).toBe(old('three'));
      expect(one().equals(fixedOnce)).toBe(true);
      const r = run('undo', at);
      expect(r.stdout).toMatch(/2 files put back as they were/);
      expect(r.status).toBe(0);
      expect(one().equals(first)).toBe(true);
      expect(readFileSync(join(at, 'sub/two.json'), 'utf8')).toBe(old('two'));
      expect(run('undo', at).stderr).toContain('no fix to undo');
    });

    it('never overwrites a file edited, deleted or replaced by a link since, and can still give the originals', () => {
      const at = set({ 'one.json': old('one'), 'sub/two.json': old('two') });
      run('fix', '--yes', at);
      const [one, two] = [join(at, 'one.json'), join(at, 'sub/two.json')];
      const fixed = readFileSync(two, 'utf8');
      const outside = join(set({}), 'outside.json');
      writeFileSync(outside, fixed);
      for (const change of [() => writeFileSync(two, `${fixed} `), () => rmSync(two), () => symlinkSync(outside, two)]) {
        change();
        const was = readFileSync(one, 'utf8');
        const r = run('undo', at);
        expect(r.status).toBe(2);
        expect(r.stderr).toContain('nothing was changed: sub');
        expect(readFileSync(one, 'utf8')).toBe(was);
      }
      expect(readFileSync(outside, 'utf8')).toBe(fixed);
      const to = join(set({}), 'originals');
      expect(run('undo', at, '--out', to).status).toBe(0);
      expect(readFileSync(join(to, 'sub/two.json'), 'utf8')).toBe(old('two'));
      expect(run('undo', at, '--out', to).status).toBe(2);
    });

    it('writes no fix when the originals cannot be saved', () => {
      const at = set({ 'one.json': old('one') });
      const blocked = join(at, 'blocked');
      writeFileSync(blocked, '');
      const r = spawnSync('node', [cli, 'fix', '--yes', at], { encoding: 'utf8', env: { ...process.env, CI: '1', DTSANITY_HOME: blocked } });
      expect(r.status).toBe(2);
      expect(r.stderr).toContain('nothing was written');
      expect(readFileSync(join(at, 'one.json'), 'utf8')).toBe(old('one'));
    });
  });

  it('keeps only the named rules with --rules, as a group prompt does', () => {
    const out = run(join(SAMPLES, 'backpack'), '--summary', '--rules', 'contrast-text').stdout;
    // A pair comes with its color-vision finding, as in the round builder.
    expect(out).toMatch(/^4 counted \+ 0 others\ncontrast-text 3\ncvd-pair 1$/m);
    expect(out).not.toContain('missing-type');
  });
});

describe('hostile token files', () => {
  it('skips symbolic links, so fix never writes outside the folder and a link loop ends', () => {
    const root = mkdtempSync(join(tmpdir(), 'dtsanity-links-'));
    const outside = join(root, 'outside.json');
    const text = '{"color":{"a":{"$type":"color","$value":"#FFF"}}}';
    writeFileSync(outside, text);
    mkdirSync(join(root, 'tokens'));
    writeFileSync(join(root, 'tokens', 'own.json'), text);
    symlinkSync(outside, join(root, 'tokens', 'link.json'));
    symlinkSync('..', join(root, 'tokens', 'loop'));
    const r = run('fix', '--yes', join(root, 'tokens'));
    expect(r.stderr).toBe('');
    expect(r.stdout).toContain('own.json');
    expect(r.stdout).not.toContain('link.json');
    expect(readFileSync(outside, 'utf8')).toBe(text);
  });

  it('prints control characters from a file as escapes, never to the terminal', () => {
    const d = mkdtempSync(join(tmpdir(), 'dtsanity-escapes-'));
    writeFileSync(join(d, 't.json'), '{"c":{"bad\\u001b]0;title\\u0007\\u202ename":{"$type":"color","$value":"#ff0000"}}}');
    for (const args of [['report'], ['report', '--json'], []]) {
      const out = run(...args, d).stdout;
      expect(out).not.toMatch(/[\u001b\u0007‮]/);
    }
    expect(run('report', d).stdout).toContain('bad\\u001b]0;title\\u0007\\u202ename');
    expect(() => JSON.parse(run('report', '--json', d).stdout)).not.toThrow();
  });

  it('reads long, repetitive values in a moment', () => {
    const d = mkdtempSync(join(tmpdir(), 'dtsanity-long-'));
    const N = 50_000;
    const values = ['1'.repeat(N) + 'x', ' 1' + ' '.repeat(N) + 'x', '{'.repeat(N) + '}'.repeat(N), '1' + ' '.repeat(N) + 'ms!'];
    const tokens = Object.fromEntries(values.flatMap((v, i) => ['dimension', 'duration', 'color'].map((t) => [`t${i}${t}`, { $type: t, $value: v }])));
    writeFileSync(join(d, 't.json'), JSON.stringify(tokens));
    const r = spawnSync('node', [cli, 'report', d], { encoding: 'utf8', timeout: 10_000, maxBuffer: 1e9 });
    expect(r.signal).toBeNull();
    expect(r.status).toBe(1);
  });
});

describe('the maturity record', () => {
  it('lists each finding as data with --json, numbered as the report numbers them', () => {
    const out = JSON.parse(run(join(SAMPLES, 'backpack'), '--json').stdout);
    expect(out.findings.length).toBeGreaterThan(0);
    expect(out.findings[0]).toMatchObject({ no: 1, rule: expect.any(String), line: expect.any(String), n: expect.any(Number), counted: expect.any(Boolean) });
    // What each stands on, as the report says it: an agent reading the data sees a requirement's condition too.
    expect(out.findings.every((f: { basis: string }) => /^(Required|Required if used together|Advice) · /.test(f.basis))).toBe(true);
    expect(out.count).toBe(out.findings.filter((f: { counted: boolean }) => f.counted).reduce((n: number, f: { n: number }) => n + f.n, 0));
  });

  it('names a finding by its rule and subject, not its line, values or wording', async () => {
    // @ts-expect-error: a plain .mjs script
    const { keyOf } = await import('../scripts/corpus-key.mjs');
    const a = keyOf('contrast-border', '`border-subtle-01` on `background` (UI part): below AA large text & UI (3) in white (has 1.71, #c6c6c6 on #ffffff). References: white: `border-subtle-01` → `gray.30`.');
    const b = keyOf('contrast-border', '`border-subtle-01` on `background` (UI part): under the UI level in white (has 2.10, #aaaaaa on #ffffff). References: white: `border-subtle-01` → `gray.40`.');
    expect(a).toBe('contrast-border · `border-subtle-01` on `background` (UI part)');
    expect(b).toBe(a);
    const c = keyOf('tier-hardcoded', 'themes/white/button.tokens.json:59 › `button-danger-hover` (white only): Component token with a raw value.');
    expect(c).toBe(keyOf('tier-hardcoded', 'themes/white/button.tokens.json:61 › `button-danger-hover` (white only): A component token with a raw value; point it at a base token.'));
  });

  it('finds the tokens a verdict names in a line that groups its places', async () => {
    // @ts-expect-error: a plain .mjs script
    const { placesOf, idsOfKey } = await import('../scripts/corpus-key.mjs');
    // Shared parents are written once, as groups, and may nest; a theme prefix doesn't make another token.
    const line = 'a.json: Set “$type”. In 4 places: `{tokens, contexts.alert.tokens}.{size-s, size-m}`. Also `Dark/color.text`.';
    expect([...placesOf(line)].sort()).toEqual(['color.text', 'contexts.alert.tokens.size-m', 'contexts.alert.tokens.size-s', 'tokens.size-m', 'tokens.size-s']);
    // A verdict's tokens: quoted in its subject, or listed last; a theme list in the subject isn't a list of tokens.
    expect(idsOfKey('missing-type · a.json · tokens.size-s, tokens.size-m')).toEqual(['tokens.size-s', 'tokens.size-m']);
    expect(idsOfKey('legacy-value · b.json › `x.1` (medium · Primary · Dark, Light only)')).toEqual(['x.1']);
    expect(idsOfKey('missing-type · tokens.Dark/a.json · tokens.Dark/color.text')).toEqual(['color.text']);
  });
});

describe('compare', () => {
  const color = (n: number) => ({ $type: 'color', $value: { colorSpace: 'srgb', components: [n, n, n] } });
  const write = (at: string, name: string, tokens: unknown) => writeFileSync(join(at, name), typeof tokens === 'string' ? tokens : JSON.stringify(tokens));
  const git = (at: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: at, stdio: 'ignore' });
  /** What the saved page holds. */
  const inPage = (file: string) => JSON.parse(/<script type="application\/json" id="tt-comparison">(.*?)<\/script>/s.exec(readFileSync(file, 'utf8'))![1]!) as { label: string; before: { name: string; text: string }[]; after: { name: string; text: string }[] };
  const repo = mkdtempSync(join(tmpdir(), 'dtsanity-compare-'));
  const tokens = join(repo, 'design/tokens');
  const out = join(repo, 'out.html');

  beforeAll(() => {
    // The page beside the command, as in the package: only its place for the comparison matters here.
    writeFileSync(join(dir, 'compare.html'), '<head><!-- tt:comparison --></head>');
    mkdirSync(tokens, { recursive: true });
    write(tokens, 'base.json', { gray: { 1: color(0.5) } });
    write(tokens, 'old.json', { teal: color(0.3) });
    write(tokens, 'package.json', { name: 'not tokens' });
    git(repo, 'init', '-q');
    git(repo, 'add', '-A');
    git(repo, 'commit', '-qm', 'one');
  });

  it('says so when nothing changed since the last commit, whatever the line endings', () => {
    write(tokens, 'base.json', `${JSON.stringify({ gray: { 1: color(0.5) } })}`);
    write(tokens, 'package.json', { name: 'still not tokens' });
    const r = run('compare', tokens, '--out', out);
    expect(r.stdout).toContain('Nothing changed since the last commit');
    expect(r.status).toBe(0);
    expect(existsSync(out)).toBe(false);
  });

  it('puts both versions in the page, and nothing in a file can end its script', () => {
    write(tokens, 'base.json', { gray: { 1: { ...color(0.2), $description: '</script><b>$&' } } });
    write(tokens, 'new.json', { plum: color(0.7) });
    rmSync(join(tokens, 'old.json'));
    const r = run('compare', tokens, '--out', out);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('3 files changed');
    expect(r.stdout).toContain('new.json (new)');
    expect(r.stdout).toContain('old.json (gone)');
    const data = inPage(out);
    expect(data.label).toMatch(/^the last commit \([0-9a-f]{7}\)$/);
    expect(data.before.map((f) => f.name)).toEqual(['base.json', 'old.json']);
    expect(data.after.map((f) => f.name)).toEqual(['base.json', 'new.json']);
    expect(data.before[0]!.text).toContain('0.5');
    expect(data.after[0]!.text).toContain('</script><b>$&');
    // Saved over only when it is a comparison.
    expect(run('compare', tokens, '--out', out).status).toBe(0);
    write(repo, 'mine.html', 'mine');
    expect(run('compare', tokens, '--out', join(repo, 'mine.html')).status).toBe(2);
    expect(readFileSync(join(repo, 'mine.html'), 'utf8')).toBe('mine');
  });

  it('compares with another commit or a folder, and says when it cannot', () => {
    expect(run('compare', tokens, '--with', 'HEAD', '--out', out).status).toBe(0);
    expect(run('compare', tokens, '--with', 'nowhere').stderr).toContain('named nowhere');
    expect(run('compare', tokens, '--with').status).toBe(2);
    expect(run('report', tokens, '--with', 'HEAD').status).toBe(2);
    const alone = mkdtempSync(join(tmpdir(), 'dtsanity-alone-'));
    write(alone, 'base.json', { gray: { 1: color(0.9) } });
    const lost = run('compare', alone);
    expect(lost.status).toBe(2);
    expect(lost.stderr).toContain('--with path/to/earlier');
    expect(run('compare', tokens, '--with', alone, '--out', out).status).toBe(0);
    expect(inPage(out).before.map((f) => f.name)).toEqual(['base.json']);
  });

  it('says when the page is missing', () => {
    renameSync(join(dir, 'compare.html'), join(dir, 'away.html'));
    const r = run('compare', tokens, '--out', out);
    renameSync(join(dir, 'away.html'), join(dir, 'compare.html'));
    expect(r.status).toBe(2);
  });
});
