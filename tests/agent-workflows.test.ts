import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SAMPLES } from './oracle/samples';

/**
 * The four workflows of docs/agent-workflows.md, each played out on a copy of a sample set.
 *
 * DTsanity is the real offline check, run as an agent runs it. The agents and the humans are
 * scripted: what they change and decide is written here, so these tests show that the check gives
 * each of them what the workflow needs, not that an AI agent follows the instructions.
 *
 * Every handover is noted as [from, to, what], and has to match the workflow's diagram.
 */

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const temp = mkdtempSync(join(tmpdir(), 'dtsanity-workflows-'));
const cli = join(temp, 'check.mjs');

interface Finding {
  rule: string;
  basis: string;
  line: string;
  n: number;
  counted: boolean;
}
interface Report {
  count: number;
  findings: Finding[];
  status: number | null;
}

const run = (...args: string[]) => spawnSync('node', [cli, ...args], { encoding: 'utf8', maxBuffer: 1e9, env: { ...process.env, CI: '1', DTSANITY_HOME: join(temp, 'home') } });
const check = (dir: string, ...part: string[]): Report => {
  const r = run('report', ...part, dir, '--json');
  return { ...(JSON.parse(r.stdout) as Report), status: r.status };
};

const key = (f: Finding) => `${f.rule} | ${f.line}`;
/** The findings only in the second report, by rule and line, as the instructions for agents say. */
const caused = (before: Report, after: Report) => {
  const had = new Set(before.findings.map(key));
  return after.findings.filter((f) => !had.has(key(f)));
};
const about = (findings: Finding[], token: string) => findings.filter((f) => f.line.includes(`\`${token}\``));

/** A copy of a sample: the samples themselves are never changed. */
const copyOf = (set: string) => {
  const dir = mkdtempSync(join(temp, `${set.replace(/\W/g, '-')}-`));
  cpSync(join(SAMPLES, set), dir, { recursive: true });
  return dir;
};
/** One edit to one place of a file; more or fewer places than one is a mistake in the test. */
const edit = (dir: string, file: string, from: string, to: string) => {
  const path = join(dir, file);
  const text = readFileSync(path, 'utf8');
  expect(text.split(from)).toHaveLength(2);
  writeFileSync(path, text.replace(from, () => to));
};

type Handover = [from: string, to: string, what: string];

beforeAll(() => {
  execFileSync('node', [join(ROOT, 'scripts/build-cli.mjs'), cli], { cwd: ROOT, stdio: 'ignore' });
}, 60_000);
afterAll(() => rmSync(temp, { recursive: true, force: true }));

describe("check an agent's own change (Primer: a lighter danger button text)", () => {
  const FILE = 'component/button.json5';
  const rest = (value: string) => `danger: {\n      fgColor: {\n        rest: {\n          '$value': '{${value}}'`;

  it('shows the agent what its change caused, until a decision by a human settles it', () => {
    const dir = copyOf('primer');
    const log: Handover[] = [];
    const ask = () => {
      log.push(['agent', 'dtsanity', 'Design tokens set']);
      const r = check(dir);
      log.push(['dtsanity', 'agent', 'Findings']);
      return r;
    };
    const before = ask();
    expect(before.count).toBeGreaterThan(0);

    // The change: the text one clear step lighter.
    edit(dir, FILE, rest('fgColor.danger'), rest('base.color.red.2'));
    const first = ask();
    // The total hides it: a finding that got worse and a new one that replaced another.
    expect(first.count).toBe(before.count);
    const mine = caused(before, first);
    expect(mine.map((f) => f.rule).sort()).toEqual(['contrast-text', 'contrast-ui']);
    expect(mine[0]!.line).toMatch(/`button\.danger\.fgColor\.rest` on `button\.danger\.bgColor\.rest`.* light \(has 1\.70/);
    expect(mine.every((f) => f.basis.startsWith('Required if used together'))).toBe(true);

    // A fix, checked again: better, and still failing in the light theme.
    edit(dir, FILE, rest('base.color.red.2'), rest('base.color.red.4'));
    const second = ask();
    expect(about(caused(before, second), 'button.danger.fgColor.rest').map((f) => f.line).join()).toMatch(/light \(has 3\.29/);

    // Another: the light theme passes, and only the light high-contrast theme doesn't.
    edit(dir, FILE, rest('base.color.red.4'), rest('base.color.red.5'));
    const third = caused(before, ask());
    expect(third).toHaveLength(1);
    expect(third[0]!.line).toMatch(/below AAA text \(7\) in light-high-contrast \(has 6\.43/);
    expect(third[0]!.line).not.toMatch(/ light \(has/);

    // Whether high contrast may fall short here is not the agent's to decide.
    log.push(['agent', 'human', 'Open questions']);
    const decision = 'base.color.red.6';
    log.push(['human', 'agent', 'Decision']);
    edit(dir, FILE, rest('base.color.red.5'), rest(decision));
    const last = ask();
    // The contrast is back to what it was. The one finding whose line differs got better: its simulated
    // contrast now falls short in fewer themes, and in none that it didn't before.
    const moved = caused(before, last);
    expect(moved).toHaveLength(1);
    const was = about(before.findings, 'button.danger.fgColor.rest').find((f) => f.line.split(' Simulated:')[0] === moved[0]!.line.split(' Simulated:')[0])!;
    const simulated = (f: Finding) => /Simulated: (.*?)\. References/.exec(f.line)![1]!.split('; ');
    expect(simulated(was)).toEqual(expect.arrayContaining(simulated(moved[0]!)));
    expect(simulated(moved[0]!).length).toBeLessThan(simulated(was).length);
    // What was there before is left alone: the exit code still says findings remain.
    expect(last.status).toBe(1);
    expect(caused(last, before)).toEqual([was]);

    const toDTsanity: Handover[] = [['agent', 'dtsanity', 'Design tokens set'], ['dtsanity', 'agent', 'Findings']];
    expect(log).toEqual([...Array(4).fill(toDTsanity).flat(), ['agent', 'human', 'Open questions'], ['human', 'agent', 'Decision'], ...toDTsanity]);
  }, 60_000);

  it('causes no findings by moving lines in a file', () => {
    const dir = copyOf('primer');
    const before = check(dir);
    const path = join(dir, FILE);
    writeFileSync(path, `\n\n\n${readFileSync(path, 'utf8')}`);
    expect(caused(before, check(dir))).toEqual([]);
  }, 30_000);
});

describe('gate a pull request (Carbon, in a git repository)', () => {
  const THEME = 'themes/tokens/themes/white/theme.tokens.json';
  const error = (value: string) => `"text-error": {\n    "$type": "color",\n    "$value": "{${value}}"`;
  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.test', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      env: Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('GIT_'))),
    }).trim();
  /** A repository with the set on main, and a branch for the pull request checked out. */
  const repository = (set: string) => {
    const dir = copyOf(set);
    git(dir, 'init', '-q', '-b', 'main');
    git(dir, 'add', '.');
    git(dir, 'commit', '-q', '-m', 'The system');
    git(dir, 'switch', '-q', '-c', 'change');
    return dir;
  };
  /** What CI does: the tokens of one commit, in a folder of their own. */
  const at = (repo: string, ref: string) => {
    const dir = mkdtempSync(join(temp, 'ref-'));
    git(repo, 'worktree', 'add', '-q', '--detach', dir, ref);
    return check(dir);
  };

  it('stops a change that breaks a contrast, and lets the fixed one through to a human', () => {
    const repo = repository('carbon');
    const log: Handover[] = [];
    const pullRequest = (value: string, was: string) => {
      edit(repo, THEME, error(was), error(value));
      git(repo, 'commit', '-q', '-am', `Error text: ${value}`);
      log.push(['agent', 'dtsanity', 'Pull request']);
      const before = at(repo, 'main');
      const after = at(repo, 'change');
      log.push(['dtsanity', 'human', 'Findings, before and after']);
      return { before, after, found: caused(before, after), gone: caused(after, before) };
    };

    const first = pullRequest('red.50', 'red.60');
    // Neither the total nor the exit code tells the two apart: the system already has findings.
    expect(first.after.count).toBe(first.before.count);
    expect([first.before.status, first.after.status]).toEqual([1, 1]);
    expect(first.found.map((f) => f.rule)).toEqual(['contrast-text']);
    expect(first.found[0]!.line).toMatch(/^`text-error` on `background` \(text\): below AA text \(4\.5\) in white \(has 3\.35/);
    log.push(['human', 'agent', 'What needs fixing']);

    const second = pullRequest('red.70', 'red.50');
    // No contrast finding now. The one line that differs is an improvement: it held in white and g10, and
    // now only in g10. Only a reader sees that, so a person approves from both versions of the finding.
    expect(second.found.map((f) => f.rule)).toEqual(['cvd-pair']);
    expect(second.gone.map((f) => f.rule)).toEqual(['cvd-pair']);
    expect(second.gone[0]!.line).toContain('(white and g10)');
    expect(second.found[0]!.line).toContain('`text-error`');
    expect(second.found[0]!.line).not.toContain('white');
    git(repo, 'switch', '-q', 'main');
    git(repo, 'merge', '-q', '--ff-only', 'change');
    expect(caused(second.after, check(repo))).toEqual([]);

    expect(log).toEqual([
      ['agent', 'dtsanity', 'Pull request'],
      ['dtsanity', 'human', 'Findings, before and after'],
      ['human', 'agent', 'What needs fixing'],
      ['agent', 'dtsanity', 'Pull request'],
      ['dtsanity', 'human', 'Findings, before and after'],
    ]);
  }, 60_000);

  it('needs only the exit code where the system has no findings', () => {
    // Carbon's palette on its own is clean.
    const repo = repository('carbon/colors');
    expect(at(repo, 'main').status).toBe(0);
    const FILE = 'tokens/colors.tokens.json';
    const text = readFileSync(join(repo, FILE), 'utf8');
    writeFileSync(join(repo, FILE), text.replace('"hex": "#', '"hex": "'));
    git(repo, 'commit', '-q', '-am', 'A broken color');
    expect(at(repo, 'change').status).toBe(1);
    git(repo, 'revert', '--no-edit', 'HEAD');
    expect(at(repo, 'change').status).toBe(0);
  }, 30_000);
});

describe('give a reviewer evidence (GitLab: lighter supplemental text)', () => {
  const TEXT = 'semantic/text.tokens.json';
  const TOOLTIP = 'contextual/tooltip.tokens.json';
  const subtle = (step: number) => `"subtle": {\n        "$value": {\n          "default": "{color.neutral.${step}}"`;

  it("lets a reviewer agent hold the author's account against the findings, round by round", () => {
    const dir = copyOf('gitlab');
    const before = check(dir);
    const log: Handover[] = [];

    /** The author's account: what it says of a token, and the system's own words it declines a finding by. */
    type Explanation = Record<string, { says: string; declines?: { file: string; words: string } }>;
    /** The reviewer trusts the findings, and a decline only when the system's files do say it. */
    const review = (explanation: Explanation) => {
      log.push(['author', 'dtsanity', 'Design tokens set']);
      const found = caused(before, check(dir));
      log.push(['dtsanity', 'reviewer', 'Findings'], ['author', 'reviewer', 'Explanation']);
      const declined = found.filter((f) =>
        Object.entries(explanation).some(
          ([token, e]) => e.declines && f.basis.startsWith('Required if used together') && f.line.startsWith(`\`${token}\``) && readFileSync(join(dir, e.declines.file), 'utf8').includes(e.declines.words),
        ),
      );
      const open = found.filter((f) => !declined.includes(f));
      if (open.length) log.push(['reviewer', 'author', 'What needs fixing']);
      return { open, declined };
    };
    const tooltip = {
      says: 'One step lighter, on the dark tooltip. It never sits on the page background.',
      declines: { file: TOOLTIP, words: 'remains the same color regardless of mode' },
    };

    edit(dir, TOOLTIP, '"{color.neutral.200}"', '"{color.neutral.100}"');
    edit(dir, TEXT, subtle(600), subtle(400));
    const first = review({ 'tooltip.text.color.subtle': tooltip, 'text.color.subtle': { says: 'A little lighter, and still easy to read.' } });
    // The account says it reads well; the measurement doesn't, also where other tokens point at this one.
    expect(about(first.open, 'text.color.subtle')).toHaveLength(5);
    expect(first.open.map((f) => f.line).join('\n')).toMatch(/^`chart\.axis\.text\.color` on /m);
    expect(first.open.map((f) => f.line).join('\n')).toMatch(/^`text\.color\.subtle` on `background\.color\.default`.*has 3\.52/m);
    // The tooltip's finding is declined by the system's own description, not by the author's word.
    expect(first.declined.map((f) => f.line.split(' on ')[0])).toEqual(['`tooltip.text.color.subtle`']);

    edit(dir, TEXT, subtle(400), subtle(500));
    const second = review({ 'tooltip.text.color.subtle': tooltip, 'text.color.subtle': { says: 'Passes on white. The rest is by design.', declines: { file: TEXT, words: 'remains the same color regardless of mode' } } });
    // True on white, and just short on the subtle background. The system's files don't say what the
    // author declines it by, so it stays open.
    expect(second.open).toHaveLength(2);
    expect(second.open.every((f) => /on `background\.color\.subtle`.*has 4\.45/.test(f.line))).toBe(true);

    edit(dir, TEXT, subtle(500), subtle(600));
    const third = review({ 'tooltip.text.color.subtle': tooltip });
    expect(third.open).toEqual([]);
    expect(third.declined).toHaveLength(1);
    log.push(['author', 'human', 'Reviewed change'], ['human', 'author', 'Response']);

    const round: Handover[] = [['author', 'dtsanity', 'Design tokens set'], ['dtsanity', 'reviewer', 'Findings'], ['author', 'reviewer', 'Explanation']];
    const back: Handover = ['reviewer', 'author', 'What needs fixing'];
    expect(log).toEqual([...round, back, ...round, back, ...round, ['author', 'human', 'Reviewed change'], ['human', 'author', 'Response']]);
  }, 60_000);
});

describe('clean up an existing system (Backpack: contrast, then the format)', () => {
  const FILE = 'base.raw.json';
  /** Set a token's color, from the set's own palette. */
  const paint = (dir: string, token: string, value: string) => {
    const path = join(dir, FILE);
    const text = readFileSync(path, 'utf8');
    const from = new RegExp(`("${token}": \\{[^}]*?"value": ")[^"]*`);
    expect(text).toMatch(from);
    writeFileSync(path, text.replace(from, (_, head: string) => head + value));
  };
  const FOREGROUND = 'PRIVATE_BUTTON_DESTRUCTIVE_NORMAL_FOREGROUND_DAY';
  const BACKGROUND = 'PRIVATE_BUTTON_DESTRUCTIVE_NORMAL_BACKGROUND_DAY';

  it('refines a part in rounds, checks the whole system each time, and goes on once a human approves', () => {
    const dir = copyOf('backpack');
    const log: Handover[] = [];
    const round = () => {
      log.push(['agent', 'dtsanity', 'Design tokens set']);
      const r = { all: check(dir), part: check(dir, 'contrast') };
      log.push(['dtsanity', 'agent', 'Findings']);
      return r;
    };
    const start = round();
    expect(start.part.count).toBe(4);

    // Round 1, with the palette's own colors. The fourth is a fill, not text: declined, and brought up.
    paint(dir, FOREGROUND, 'rgb(200, 4, 86)'); // BERRY_75
    paint(dir, 'TEXT_TERTIARY_LIGHT_COLOR', 'rgb(104, 105, 127)'); // SKY_GRAY_TINT_02
    paint(dir, 'TEXT_TERTIARY_DARK_COLOR', 'rgb(178, 178, 191)'); // SKY_GRAY_TINT_04
    const one = round();
    expect(one.part.findings.map((f) => f.line.split(' on ')[0])).toEqual(['`props.PRIVATE_SEGMENTED_CONTROL_SURFACE_CONTRAST_ON_NIGHT`']);
    // The contrast report alone looks done. The whole system shows the button now fails with color blindness.
    const side = caused(start.all, one.all);
    expect(side.map((f) => f.rule)).toEqual(['cvd-pair']);
    expect(side[0]!.line).toMatch(new RegExp(`${FOREGROUND}.*Deuteranopia.*Tritanopia`));

    // Round 2: on white, nothing new is left.
    paint(dir, BACKGROUND, 'rgb(255, 255, 255)');
    const two = round();
    expect(caused(start.all, two.all)).toEqual([]);
    expect(two.all.count).toBe(start.all.count - 3);
    log.push(['agent', 'human', 'Refined part'], ['human', 'agent', 'What to refine']); // "The button needs its fill."

    // Round 3: the lightest gray. One finding stays, smaller than in round 1, and the human accepts it.
    paint(dir, BACKGROUND, 'rgb(239, 243, 248)'); // GREY_10
    const three = round();
    const left = caused(start.all, three.all);
    expect(left.map((f) => f.rule)).toEqual(['cvd-pair']);
    expect(left[0]!.line).toContain('Deuteranopia');
    expect(left[0]!.line).not.toContain('Tritanopia');
    expect(three.part.count).toBe(1);
    log.push(['agent', 'human', 'Refined part'], ['human', 'agent', 'Approval']);

    // The next part. The safe fixes write files, so they are shown first and run once approved.
    const text = readFileSync(join(dir, FILE), 'utf8');
    expect(run('fix', 'format', '--dry-run', dir).stdout).toMatch(/What would be fixed \(DTCG format only\): 60 safe fixes/);
    expect(readFileSync(join(dir, FILE), 'utf8')).toBe(text);
    log.push(['agent', 'human', 'Refined part'], ['human', 'agent', 'Approval']);
    expect(run('fix', '--yes', 'format', dir).stdout).toMatch(/What is fixed \(DTCG format only\): 60 safe fixes/);
    const four = round();
    const format = check(dir, 'format');
    expect(format.count).toBeLessThan(check(join(SAMPLES, 'backpack'), 'format').count);
    // The approved part is as it was approved, though its file was written anew.
    expect(four.part.findings.map(key)).toEqual(three.part.findings.map(key));
    expect(check(dir, 'vision').findings.map(key)).toEqual(expect.arrayContaining(left.map(key)));
    // Findings remain, and that's fine: approval isn't zero findings.
    expect(four.all.count).toBeGreaterThan(0);

    const check1: Handover[] = [['agent', 'dtsanity', 'Design tokens set'], ['dtsanity', 'agent', 'Findings']];
    const approved: Handover[] = [['agent', 'human', 'Refined part'], ['human', 'agent', 'Approval']];
    expect(log).toEqual([...check1, ...check1, ...check1, ['agent', 'human', 'Refined part'], ['human', 'agent', 'What to refine'], ...check1, ...approved, ...approved, ...check1]);
  }, 60_000);
});
