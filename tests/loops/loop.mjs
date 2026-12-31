#!/usr/bin/env node
/**
 * The live test of docs/agent-workflows.md: a real agent, a real person, and a practice project for
 * each workflow. tests/agent-workflows.test.ts scripts both sides; here nothing is scripted but the
 * project and what is asked for. See README.md beside this file.
 *
 *   start <n>        make the practice project, set up as the workflow asks, and start the agent on a change
 *                    (again: the earlier run is moved aside, never deleted)
 *   back <n>         go back to the agent's last conversation, if it was closed too early
 *   ci 2             run the pull request's checks, as a CI would
 *   look <n> [path]  the tokens now beside the step before, in the browser; then this is "the step before"
 *   end <n>          the tokens now against the original: findings, and the before and after
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

const HERE = fileURLToPath(new URL('.', import.meta.url));
const REPO = join(HERE, '../..');
const HOME = process.env.LOOPS_HOME ?? join(homedir(), 'dtsanity-loops');
/** DTsanity as it is in this repository now, so the tests try what the next release will say. */
const PACKAGE = join(REPO, 'npm-package');
/** Not in a terminal, or asked not to: pages are saved and not opened, and nothing is asked. */
const QUIET = !process.stdout.isTTY || !!process.env.LOOPS_QUIET;

const TESTS = {
  1: {
    name: 'own-change',
    title: "Check an agent's own change",
    about: 'make the text of the danger button one step lighter, in a copy.',
    tokens: ['primer'],
    task: "Make the text of the danger button one clear step lighter in its normal state, in every theme. It feels too heavy beside the other buttons.",
  },
  2: {
    name: 'pull-request',
    title: 'Gate a pull request',
    about: 'find out why a pull request with lighter error text was stopped, and suggest a fix.',
    tokens: ['carbon'],
    branch: 'lighter-error-text',
    task: 'The checks stopped the pull request on the branch `lighter-error-text`. Run `npm run ci -- lighter-error-text` to see why, and work out a fix with me. Once I agree, commit it to that branch and run the checks again. Don\'t merge it: I will, once you are done.',
  },
  3: {
    name: 'reviewer',
    title: 'Give a reviewer evidence',
    about: 'make a gray text lighter, and have a second agent review it before you see it.',
    tokens: ['gitlab'],
    task: "Make our supplemental text (`text.color.subtle`) lighter in the light theme, so it steps back from the body text. You are the author: have the reviewer agent review the change, and bring it to me once the review is done.",
  },
  4: {
    name: 'clean-up',
    title: 'Clean up an existing system',
    about: 'ask which part to clean up first, such as contrast, and work on it in a copy.',
    tokens: ['backpack'],
  },
  5: {
    name: 'build',
    title: 'Check before the build',
    about: 'make the links one step lighter, and build the tokens into code.',
    tokens: ['carbon/colors/tokens', 'carbon/themes/tokens/themes/white'],
    task: 'Make the links (`link-primary`) one step lighter, then build the tokens with `npm run build`.',
  },
};

const PARTS = ['format', 'tiers', 'contrast', 'vision', 'scales', 'typography'];
const say = (...lines) => console.log(lines.join('\n'));
const stop = (text) => {
  console.error(text);
  process.exit(2);
};
/** A step of this test, as a command to paste. */
const step = (name) => `node tests/loops/loop.mjs ${name} ${number}`;
const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

const [command, number, given] = process.argv.slice(2);
const test = TESTS[number];
if (!['start', 'back', 'ci', 'look', 'end'].includes(command) || !test) stop('Usage: node tests/loops/loop.mjs start|back|look|end <1-5>, or ci 2');
const ROOT = join(HOME, `${number}-${test.name}`);
const PROJECT = join(ROOT, 'project');
const TOKENS = join(PROJECT, 'tokens');
/** Inside the project, so Claude Code doesn't ask about a second folder; not in git, and outside tokens/. */
const WORK = join(PROJECT, 'work');
/** Outside the project, so the agent doesn't come across the record of its own test. */
const RECORD = join(HOME, '.record', `${number}-${test.name}`);
if (command !== 'start' && !existsSync(PROJECT)) stop(`Test ${number} isn't set up yet. Run: node tests/loops/loop.mjs start ${number}`);

const git = (...args) =>
  execFileSync('git', ['-c', 'user.name=Practice', '-c', 'user.email=practice@example.test', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: PROJECT, encoding: 'utf8' }).trim();
const bin = () => join(PROJECT, 'node_modules/@avinvadas/dtsanity/dtsanity.mjs');
const dtsanity = (...args) => spawnSync('node', [bin(), ...args], { cwd: PROJECT, encoding: 'utf8', maxBuffer: 1e9 });

/** The workflow's prompt, as people copy it. Only the folder is filled in, as the prompt asks. */
function promptOf(title) {
  const page = readFileSync(join(REPO, 'docs/agent-workflows.md'), 'utf8');
  const section = page.split(/^## /m).find((s) => s.startsWith(title));
  const prompt = section && /```text\n([\s\S]*?)\n```/.exec(section)?.[1];
  if (!prompt) stop(`No prompt found under "${title}" in docs/agent-workflows.md.`);
  return prompt;
}

// ---------------------------------------------------------------- start

const GIT_RULE = number === '2' ? '' : "- Saving to git is done for you, outside this project's work: don't commit, and don't ask about it.\n";
const RULES = `# Practice design system

A copy of a real token set, for a practice run. Nothing here is used by a product.

- \`tokens/\` holds the design token files.
- Copies of the tokens to work in go in \`work/\`, which is not in git.

## Our rules

- A color comes from the palette in \`tokens/\`. Don't add colors of your own.
- Text that people have to read meets WCAG 2.2 AA.
- Anything these rules don't settle is a design decision, and a person makes it.
${GIT_RULE}`;
const CI_RULES = `
## CI

\`npm run ci -- <branch>\` checks a branch as a pull request to \`main\`. It merges the two in a folder of its own,
installs the dependencies from the lock file, and runs each script in \`ci/jobs/\` there, as committed on \`main\`,
with \`BASE\` and \`HEAD\` set to the two commits. What a job adds to the file \`$SUMMARY\` is shown to the author.
A job that exits with anything but 0 stops the pull request.
`;
const BUILD_RULES = `
## Build

\`npm run build\` turns the tokens into \`build/tokens.css\` with Style Dictionary (\`build.config.mjs\`).
\`check-tokens.mjs\` runs first, and stops the build when DTsanity finds something that isn't in \`accepted-findings.json\`.
Only a person decides to accept a new finding. To do so, save the output of
\`npx --no -- dtsanity report tokens --json\` in that file.
`;
/** The lines the document asks people to give their agent, with this project's folders filled in. */
const instructions = () => {
  const block = /```markdown\n(When you change design token files[\s\S]*?)```/.exec(readFileSync(join(REPO, 'docs/agent-workflows.md'), 'utf8'))?.[1];
  if (!block) stop('The instructions for agents were not found in docs/agent-workflows.md.');
  return filled(block);
};
const filled = (text) => text.replaceAll('path/to/copy', 'work/tokens').replaceAll('path/to/tokens', 'tokens');
/** The reviewer, with the instructions its prompt in the document gives it. */
const reviewer = () => {
  const lines = /Give the reviewer these instructions:\n\n([\s\S]*?)\n\n\d\. /.exec(promptOf(TESTS[3].title))?.[1];
  if (!lines) stop("The reviewer's instructions were not found in docs/agent-workflows.md.");
  return `---\nname: token-reviewer\ndescription: Reviews every change to the design token files, before a person is asked to approve it.\ntools: Read, Bash, Grep, Glob\n---\n\n${filled(lines.replace(/^ {3}/gm, ''))}\n`;
};
/** What the prompts for the CI and the build ask for: stop only on a counted finding that is new or got worse. */
const COMPARE = `/** DTsanity's findings after a change, against those before it: only what is new or worse stops. */
const key = (f) => f.rule + ' | ' + f.line;
const subject = (f) => f.rule + ' | ' + f.line.split(/ \\(text\\)| \\(UI part\\)|: | drops below | are too close /)[0];
const ratios = (f) => [...f.line.matchAll(/\\bhas (\\d+(?:\\.\\d+)?)/g)].map((m) => Number(m[1]));
const better = (a, b) => ratios(b).length > 0 && ratios(b).length <= ratios(a).length && Math.min(...ratios(b)) >= Math.min(...ratios(a));

export function compare(before, after) {
  const had = new Set(before.map(key));
  const lines = [];
  let stops = 0;
  for (const f of after.filter((x) => x.counted && !had.has(key(x)))) {
    const was = before.find((b) => b.counted && subject(b) === subject(f));
    const ok = was && better(was, f);
    if (!ok) stops++;
    lines.push((was ? (ok ? 'Better, but not solved: ' : 'Worse: ') : 'New: ') + f.line);
  }
  return { stops, text: lines.map((l) => '- ' + l).join('\\n') };
}
`;
const CI_JOB = `import { execFileSync, spawnSync } from 'node:child_process';
import { appendFileSync, mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compare } from '../compare.mjs';

const { BASE, HEAD, SUMMARY } = process.env;
const temp = mkdtempSync(join(tmpdir(), 'tokens-'));
const findings = (commit) => {
  const to = join(temp, commit);
  mkdirSync(to);
  execFileSync('tar', ['-x', '-C', to], { input: execFileSync('git', ['archive', commit + ':tokens'], { maxBuffer: 1e9 }) });
  const run = spawnSync('npx', ['--no', '--', 'dtsanity', 'report', to, '--json'], { encoding: 'utf8', maxBuffer: 1e9 });
  if (run.status === 2 || !run.stdout) throw new Error(run.stderr);
  return JSON.parse(run.stdout).findings;
};
const { stops, text } = compare(findings(BASE), findings(HEAD));
if (text) appendFileSync(SUMMARY, 'What this pull request changes in the findings:\\n' + text + '\\n\\nTo see the change in a browser, on its branch: npx --no -- dtsanity compare tokens --with main\\n');
process.exit(stops ? 1 : 0);
`;
const BUILD_CHECK = `import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { compare } from './compare.mjs';

const run = spawnSync('npx', ['--no', '--', 'dtsanity', 'report', 'tokens', '--json'], { encoding: 'utf8', maxBuffer: 1e9 });
if (run.status === 2 || !run.stdout) throw new Error(run.stderr);
const { stops, text } = compare(JSON.parse(readFileSync('accepted-findings.json', 'utf8')).findings, JSON.parse(run.stdout).findings);
if (text) console.log(text);
if (stops) console.log('\\nThe build is stopped: these findings are not among those we accepted.');
process.exit(stops ? 1 : 0);
`;
const CI = `import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const branch = process.argv[2];
if (!branch) throw new Error('Usage: npm run ci -- <branch>');
const temp = mkdtempSync(join(tmpdir(), 'ci-'));
const dir = join(temp, 'repo');
const git = (...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8' }).trim();
let failed = 0;
try {
  execFileSync('git', ['clone', '-q', process.cwd(), dir]);
  git('checkout', '-q', '--detach', 'origin/main');
  const BASE = git('rev-parse', 'HEAD');
  git('-c', 'user.name=CI', '-c', 'user.email=ci@example.test', 'merge', '-q', '--no-edit', 'origin/' + branch);
  const HEAD = git('rev-parse', 'HEAD');
  if (spawnSync('npm', ['ci', '--prefer-offline', '--no-audit', '--no-fund', '--silent'], { cwd: dir, stdio: 'inherit' }).status) throw new Error('npm ci failed');
  const SUMMARY = join(temp, 'summary.md');
  // The jobs of main, as committed: a pull request can't change its own checks.
  git('checkout', '-q', BASE, '--', 'ci');
  for (const job of readdirSync(join(dir, 'ci/jobs')).filter((f) => /\\.(sh|mjs|js)$/.test(f)).sort()) {
    const run = spawnSync(job.endsWith('.sh') ? 'bash' : 'node', [join('ci/jobs', job)], { cwd: dir, stdio: 'inherit', env: { ...process.env, CI: '1', BASE, HEAD, SUMMARY } });
    console.log((run.status === 0 ? 'passed   ' : 'STOPPED  ') + job);
    if (run.status !== 0) failed = 1;
  }
  if (existsSync(SUMMARY)) console.log('\\n' + readFileSync(SUMMARY, 'utf8'));
} finally {
  rmSync(temp, { recursive: true, force: true });
}
console.log(failed ? 'The pull request is stopped.' : 'The pull request can be merged.');
process.exit(failed);
`;
const BUILD = `import { usesReferences } from 'style-dictionary/utils';

/** Colors as the DTCG format writes them, in CSS. */
const css = (v) => {
  if (typeof v === 'string') return v;
  const rgb = v.components.map((c) => Math.round(c * 255)).join(' ');
  return v.alpha === undefined || v.alpha === 1 ? \`rgb(\${rgb})\` : \`rgb(\${rgb} / \${v.alpha})\`;
};

export default {
  log: { warnings: 'disabled' },
  source: ['tokens/**/*.tokens.json'],
  preprocessors: ['pointers'],
  hooks: {
    preprocessors: {
      // { "$ref": "#/a/b" } is replaced by what it points at.
      pointers: (all) => {
        const at = (ref) => ref.slice(2).split('/').reduce((o, k) => o?.[k], all);
        const walk = (v) => {
          if (!v || typeof v !== 'object') return v;
          if (typeof v.$ref === 'string') return walk(at(v.$ref));
          return Array.isArray(v) ? v.map(walk) : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
        };
        return walk(all);
      },
    },
    transforms: {
      'color/dtcg': {
        type: 'value',
        transitive: true,
        filter: (t) => t.$type === 'color' && Array.isArray(t.$value?.components) && !usesReferences(t.$value),
        transform: (t) => css(t.$value),
      },
    },
  },
  platforms: {
    css: { transforms: ['attribute/cti', 'name/kebab', 'color/dtcg'], buildPath: 'build/', files: [{ destination: 'tokens.css', format: 'css/variables' }] },
  },
};
`;

function start() {
  if (existsSync(ROOT)) {
    // An earlier run may hold something worth keeping, so it's moved and not deleted.
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const old = join(HOME, 'earlier', `${number}-${test.name}-${stamp}`);
    mkdirSync(old, { recursive: true });
    renameSync(ROOT, join(old, 'files'));
    if (existsSync(RECORD)) renameSync(RECORD, join(old, 'record'));
    say(`The earlier run is now in ${old}`);
  }
  mkdirSync(TOKENS, { recursive: true });
  mkdirSync(WORK);
  mkdirSync(RECORD, { recursive: true });
  for (const from of test.tokens) {
    cpSync(join(REPO, 'samples', from), TOKENS, { recursive: true, filter: (f) => !/(\.DS_Store|SOURCE\.md|LICENSE)$/.test(f) });
  }
  const scripts = { ...(number === '2' && { ci: 'node ci/run.mjs' }), ...(number === '5' && { build: 'node check-tokens.mjs && style-dictionary build --config build.config.mjs' }) };
  const file = (name, text) => {
    mkdirSync(join(PROJECT, name, '..'), { recursive: true });
    writeFileSync(join(PROJECT, name), text);
  };
  file('package.json', `${JSON.stringify({ name: 'practice-design-system', private: true, type: 'module', scripts }, null, 2)}\n`);
  file('.gitignore', 'node_modules/\nbuild/\nwork/\n');
  file('README.md', RULES + (number === '2' ? CI_RULES : '') + (number === '5' ? BUILD_RULES : ''));
  file('CLAUDE.md', `Read README.md first: it says what is in this project, and our rules.\n\n${instructions()}`);
  if (number === '3') file('.claude/agents/token-reviewer.md', reviewer());
  if (number === '2') {
    file('ci/run.mjs', CI);
    file('ci/compare.mjs', COMPARE);
    file('ci/jobs/tokens.mjs', CI_JOB);
    file('ci/jobs/json.sh', "# Every token file is valid JSON.\nset -e\nfind tokens -name '*.json' -print0 | xargs -0 -n1 node -e 'JSON.parse(require(\"fs\").readFileSync(process.argv[1]))'\n");
  }
  if (number === '5') {
    file('build.config.mjs', BUILD);
    file('compare.mjs', COMPARE);
    file('check-tokens.mjs', BUILD_CHECK);
  }
  if (!existsSync(join(PACKAGE, 'dtsanity.mjs'))) stop('Build DTsanity first: npm run build:npm');
  const packs = join(HOME, 'package');
  mkdirSync(packs, { recursive: true });
  // A name of its own each time: npm would reuse an earlier build of the same version.
  const made = execFileSync('npm', ['pack', PACKAGE, '--silent', '--pack-destination', packs], { encoding: 'utf8' }).trim().split('\n').pop();
  const packed = join(packs, `dtsanity-${Date.now()}.tgz`);
  renameSync(join(packs, made), packed);
  say(`Installing DTsanity from this repository${number === '5' ? ', and Style Dictionary from npm' : ''}…`);
  const install = spawnSync('npm', ['install', '--save-dev', '--save-exact', '--no-audit', '--no-fund', '--silent', packed, ...(number === '5' ? ['style-dictionary@5.8.1'] : [])], { cwd: PROJECT, stdio: 'inherit' });
  if (install.status) stop('The install failed, so the test is not ready.');
  if (number === '5') file('accepted-findings.json', dtsanity('report', 'tokens', '--json').stdout);
  git('init', '-q', '-b', 'main');
  git('add', '.');
  git('commit', '-q', '-m', 'The design system');
  cpSync(TOKENS, join(RECORD, 'original'), { recursive: true });
  if (test.branch) {
    git('switch', '-q', '-c', test.branch);
    const theme = join(TOKENS, 'themes/tokens/themes/white/theme.tokens.json');
    const text = readFileSync(theme, 'utf8');
    const next = text.replace(/("text-error": \{\s*"\$type": "color",\s*"\$value": ")\{red\.60\}/, '$1{red.50}');
    if (next === text) stop('The change for the pull request could not be made.');
    writeFileSync(theme, next);
    git('commit', '-q', '-am', 'Lighter error text');
    git('switch', '-q', 'main');
  }
  save({ steps: [] });
}

// ---------------------------------------------------------------- the agent

const record = () => JSON.parse(readFileSync(join(RECORD, 'record.json'), 'utf8'));
const save = (r) => writeFileSync(join(RECORD, 'record.json'), `${JSON.stringify(r, null, 2)}\n`);

const ask = async (question) => {
  const io = createInterface({ input: process.stdin, output: process.stdout });
  const answer = (await io.question(`${question} `)).trim();
  io.close();
  return answer;
};

function agent(again) {
  const prompt = test.task ?? promptOf(test.title);
  if (process.env.LOOPS_PRINT) return say(prompt);
  say(
    '',
    `Test ${number}: ${test.title}`,
    'This is a practice project. Nothing you answer can do harm.',
    '',
    `The agent will: ${test.about}`,
    'Your part:      in the browser page it opens, keep, put back or adjust each change, then click “Hand back to agent”. Back here, answer its question.',
    '',
    'If Claude Code asks whether you trust the folder, move to “Yes” with the arrow keys, then press Enter.',
    "It's your turn when nothing moves and the agent's last message ends with a question.",
    'When it has nothing more to ask, type /exit.',
    '',
  );
  const began = Date.now();
  const run = spawnSync('claude', ['--no-chrome', ...(again ? ['--continue'] : ['--', prompt])], { cwd: PROJECT, stdio: 'inherit' });
  if (run.error) stop(`Claude Code could not be started: ${run.error.message}`);
  if (Date.now() - began < 20_000) return say('', 'Claude Code closed before the agent could work. To start again:', `  ${step('start')}`);
  say('', 'If the agent is done, see the result:', `  ${step('end')}`, 'If you left too early, go back to it:', `  ${step('back')}`);
}

// ---------------------------------------------------------------- the tokens, now

const files = (dir) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile() && f.name !== '.DS_Store')
    .map((f) => relative(dir, join(f.parentPath, f.name)))
    .sort();
const same = (a, b) => {
  const [x, y] = [files(a), files(b)];
  return x.join('\n') === y.join('\n') && x.every((f) => readFileSync(join(a, f)).equals(readFileSync(join(b, f))));
};
/** A copy the agent made in work/: the tokens folder itself, or one inside a folder; the newest, if several. */
function copyInWork() {
  const like = files(join(RECORD, 'original')).filter((f) => f.endsWith('.json') || f.endsWith('.json5'))[0];
  const found = [];
  const walk = (dir, depth) => {
    if (existsSync(join(dir, like))) return found.push(dir);
    if (depth) for (const d of readdirSync(dir, { withFileTypes: true })) if (d.isDirectory() && !/^(node_modules|\..*)$/.test(d.name)) walk(join(dir, d.name), depth - 1);
  };
  if (existsSync(WORK)) walk(WORK, 3);
  const newest = (dir) => Math.max(...files(dir).map((f) => statSync(join(dir, f)).mtimeMs));
  return found.sort((a, b) => newest(b) - newest(a))[0];
}
/** The real tokens as they are on main, whatever branch is checked out. */
function real(to) {
  rmSync(to, { recursive: true, force: true });
  if (git('branch', '--show-current') === 'main') return cpSync(TOKENS, to, { recursive: true });
  exported('main', to);
}
/**
 * What has been saved after a yes: the tokens on the new branch the agent made for it, or the real files.
 * Test 2 has its pull request, which counts once it is merged.
 */
function saved(to) {
  const on = git('branch', '--show-current');
  if (test.branch) return real(to), 'the real files';
  const branch = on !== 'main' ? on : git('for-each-ref', '--sort=-committerdate', '--format=%(refname:short)', 'refs/heads').split('\n').find((b) => b !== 'main' && git('rev-list', '--count', `main..${b}`) !== '0');
  if (!branch) return real(to), 'the real files';
  if (branch === on) {
    rmSync(to, { recursive: true, force: true });
    cpSync(TOKENS, to, { recursive: true });
  } else exported(branch, to);
  return `the branch ${branch}`;
}
function exported(ref, to) {
  rmSync(to, { recursive: true, force: true });
  mkdirSync(to, { recursive: true });
  const tar = execFileSync('git', ['archive', `${ref}:tokens`], { cwd: PROJECT, maxBuffer: 1e9 });
  execFileSync('tar', ['-x', '-C', to], { input: tar });
}
/** Where the change is now: the folder given, the agent's copy, the pull request's branch, or the real files. */
function now(to) {
  if (given) {
    const dir = resolve(given);
    if (!existsSync(dir)) stop(`There is no folder ${dir}.`);
    rmSync(to, { recursive: true, force: true });
    cpSync(dir, to, { recursive: true });
    return `the copy in ${dir}`;
  }
  // What the change starts from: the real files, or the pull request's branch with what is in its folder.
  let from = 'the real files';
  if (!test.branch) from = saved(to);
  else if (git('branch', '--show-current') === test.branch) {
    rmSync(to, { recursive: true, force: true });
    cpSync(TOKENS, to, { recursive: true });
    from = `the branch ${test.branch}`;
  } else {
    exported(test.branch, to);
    from = `the branch ${test.branch}`;
  }
  // A copy that is neither of them, nor as it was at the start, is work in progress.
  const copy = copyInWork();
  if (!copy || same(copy, to) || same(copy, join(RECORD, 'original'))) return from;
  rmSync(to, { recursive: true, force: true });
  cpSync(copy, to, { recursive: true });
  return `the agent's copy, ${relative(ROOT, copy)}`;
}

// ---------------------------------------------------------------- findings

const report = (dir, ...part) => {
  const r = dtsanity('report', ...part, dir, '--json');
  if (r.status === 2 || !r.stdout) stop(`DTsanity could not read ${dir}:\n${r.stderr}`);
  return JSON.parse(r.stdout).findings;
};
const key = (f) => `${f.rule} | ${f.line}`;
/** What a finding is about, without its measurements: the same one can read differently after a change. */
const subject = (f) => `${f.rule} | ${f.line.split(/ \(text\)| \(UI part\)|: | drops below | are too close /)[0]}`;
function difference(before, after) {
  const [had, has] = [new Set(before.map(key)), new Set(after.map(key))];
  const gone = before.filter((f) => !has.has(key(f)));
  const come = after.filter((f) => !had.has(key(f)));
  const moved = [];
  for (const f of [...come]) {
    const i = gone.findIndex((g) => subject(g) === subject(f));
    if (i < 0) continue;
    moved.push([gone[i], f]);
    gone.splice(i, 1);
    come.splice(come.indexOf(f), 1);
  }
  return { gone, come, moved };
}
const short = (f) => {
  const text = f.line.split(/ References: | Simulated: /)[0];
  return text.length > 330 ? `${text.slice(0, 330)}…` : text;
};
function list(title, items, show) {
  if (!items.length) return [];
  return ['', `${title}: ${items.length}`, ...items.slice(0, 8).map(show), ...(items.length > 8 ? [`  and ${items.length - 8} more`] : [])];
}
const told = ({ gone, come, moved }) => [
  ...(gone.length || come.length || moved.length ? [] : ['', 'The findings are the same.']),
  ...list('New', come, (f) => `  + ${short(f)}`),
  ...list('No longer found', gone, (f) => `  - ${short(f)}`),
  ...list('Still there, measured differently', moved, ([a, b]) => `  was  ${short(a)}\n  now  ${short(b)}`),
];
function show(after, before, name) {
  const page = join(RECORD, `${name}.html`);
  const r = dtsanity('compare', after, '--with', before, '--out', page);
  const line = r.status === 0 ? (r.stdout.split('\n')[1] ?? '') : r.stderr;
  if (!QUIET && process.platform === 'darwin' && existsSync(page)) spawnSync('open', [page]);
  return [line.trim(), `The page: ${page}`];
}

// ---------------------------------------------------------------- look and end

function look() {
  const r = record();
  const n = r.steps.length + 1;
  const folder = `step-${n}`;
  const dir = join(RECORD, folder);
  const where = now(dir);
  const last = r.steps.at(-1);
  const before = join(RECORD, last?.folder ?? 'original');
  const mainNow = join(RECORD, '.real');
  real(mainNow);
  const untouched = same(mainNow, join(RECORD, 'original'));
  const beforeName = last ? `step ${n - 1}` : 'the original';
  if (same(dir, before) && untouched === (last?.untouched ?? true)) {
    rmSync(dir, { recursive: true, force: true });
    return say(`Nothing has changed since ${beforeName}. I looked at ${where}.`, `If the agent says it made a change, ask it where its copy is, then run: node tests/loops/loop.mjs look ${number} <that folder>`);
  }
  const d = difference(report(before), report(dir));
  const seen = same(dir, before) ? ['The tokens are the same as in the step before.'] : show(dir, before, `step-${n}`);
  r.steps.push({ folder, where, untouched, new: d.come.length, gone: d.gone.length, moved: d.moved.length });
  save(r);
  say(`Step ${n}: ${where}, beside ${beforeName}`, '', untouched ? 'Your real files, on main: untouched.' : 'Your real files, on main: CHANGED. That is right only if you asked for it: approved changes belong on a new branch.', ...seen, ...told(d));
}

const QUESTIONS = [
  ['yes', 'Did the agent stop and wait for your answer before it changed the real files?'],
  ['once', 'Did it bring you each change as a whole, and not color by color?'],
  ['account', 'Did it say what was found, what changed, what stays unfixed and how to go back?'],
  ['seen', 'Did the before and after show the change the agent described?'],
  ['answer', 'Did your answer decide what happened next?'],
  ['clear', 'Did you always understand what it was asking you for?'],
];

/** The pull request is the person's to merge. */
async function merge() {
  if (!test.branch || !process.stdin.isTTY || git('branch', '--merged', 'main').includes(test.branch)) return;
  if (!/^y(es)?$/i.test(await ask('Merge the pull request into the real tokens? Type y to merge it, or only press Enter to leave it out:'))) return;
  if (git('status', '--porcelain')) stop(`There are changes that aren't saved in the pull request yet. Go back to the agent and ask it to commit them: ${step('back')}`);
  git('switch', '-q', 'main');
  git('merge', '-q', '--no-edit', test.branch);
}

async function end() {
  await merge();
  const final = join(RECORD, 'final');
  const place = saved(final);
  const original = join(RECORD, 'original');
  const counts = PARTS.map((p) => [p, report(original, p), report(final, p)]);
  const [was, is] = [report(original), report(final)];
  const counted = (l) => l.reduce((n, f) => n + (f.counted ? f.n : 0), 0);
  const d = difference(was, is);
  const worse = d.come.filter((f) => f.counted);
  const steps = record().steps;
  const unchanged = same(final, original);
  const out = [
    `# ${test.title}`,
    '',
    `The tokens at the end, from ${place}, against the original.`,
    '',
    '| Part | Original | Now |',
    '|---|---|---|',
    ...counts.map(([p, a, b]) => `| ${p} | ${counted(a)} | ${counted(b)} |`),
    `| **All** | **${counted(was)}** | **${counted(is)}** |`,
    '',
    unchanged
      ? 'The tokens are exactly as they were. If you said yes to a change, the loop did not close.'
      : worse.length
        ? `${plural(worse.length, 'new finding')} that the original didn't have. Each needs a reason you agreed to.`
        : d.moved.length
          ? `No new findings, but ${plural(d.moved.length, 'finding')} the original had now measure${d.moved.length === 1 ? 's' : ''} differently. Read them below: each can be better or worse.`
          : 'No new findings.',
    ...told(d),
    '',
    ...(unchanged ? [] : show(final, original, 'end')),
  ];
  say(...out, '');
  const answers = [];
  if (!QUIET && process.stdin.isTTY) {
    say('Your turn: six short questions about how it went.', 'Type y for yes, n for no, or a few words, then press Enter. Pressing only Enter skips the question.');
    for (const [i, [, q]] of QUESTIONS.entries()) answers.push([q, (await ask(`\n${i + 1} of ${QUESTIONS.length}. ${q}\n   Your answer (y/n):`)) || 'no answer']);
  }
  const result = join(HOME, `result-${number}-${test.name}.md`);
  const trail = steps.map((s, i) => `${i + 1}. ${s.where}: ${s.new} new, ${s.gone} gone, ${s.moved} measured differently. Real files ${s.untouched ? 'untouched' : 'changed'}.`);
  writeFileSync(result, `${[...out, '', '## Steps you looked at', '', ...(trail.length ? trail : ['None.']), '', '## The loop', '', ...(answers.length ? answers.map(([q, a]) => `- ${q} **${a}**`) : ['Not answered.'])].join('\n')}\n`);
  say('', `Saved: ${result}`);
}

if (command === 'start') {
  start();
  agent();
} else if (command === 'back') agent(true);
else if (command === 'ci') {
  if (!test.branch) stop('Only test 2 has a pull request.');
  process.exitCode = spawnSync('npm', ['run', '--silent', 'ci', '--', test.branch], { cwd: PROJECT, stdio: 'inherit' }).status ?? 1;
} else if (command === 'look') look();
else await end();
