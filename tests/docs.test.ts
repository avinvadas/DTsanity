import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { COMMAND_LINE } from '../src/policy/principles';
import { LEVELS, RULES } from '../src/policy/rules';

/** The documents say what the tool does now: its commands and options, and one set of instructions for agents. */

const read = (path: string) => readFileSync(fileURLToPath(new URL(`../${path}`, import.meta.url)), 'utf8');
const help = read('src/cli/check.ts');
const COMMANDS = [...new Set([...help.matchAll(/^ {2}dtsanity ([a-z]+) /gm)].map((m) => m[1]!))];
const OPTIONS = [...new Set([...help.matchAll(/^ {2}(--[a-z-]+)/gm)].map((m) => m[1]!))];

describe('the documents', () => {
  it('reads the commands and options from the help text', () => {
    expect(COMMANDS).toEqual(expect.arrayContaining(['report', 'fix', 'undo', 'compare']));
    expect(OPTIONS.length).toBeGreaterThan(6);
  });

  it.each(['README.md', 'npm-package/README.md', 'public/llms.txt', 'docs/features.md'])('%s names every command', (path) => {
    const text = read(path);
    expect(COMMANDS.filter((c) => !new RegExp(`(dtsanity |\`)${c}\\b`).test(text))).toEqual([]);
  });

  it('the page names every command', () => {
    const named = COMMAND_LINE.commands.map(([c]) => c.split(' ')[0]);
    expect(COMMANDS.filter((c) => !named.includes(c))).toEqual([]);
  });

  it('the npm README lists every option', () => {
    const text = read('npm-package/README.md');
    expect(OPTIONS.filter((o) => !text.includes(`\`${o}`))).toEqual([]);
  });

  it('the instructions for agents read the same wherever they are repeated', () => {
    const npm = read('npm-package/README.md');
    const flows = read('docs/agent-workflows.md');
    const block = /```markdown\n(When you change design token files[\s\S]*?)```/.exec(npm)![1]!;
    expect(flows).toContain(block);
    expect(flows).toContain(block.trimEnd().split('\n').map((l) => `   ${l}`).join('\n'));

    const part = (text: string, from: string, to: string) => text.slice(text.indexOf(from), text.indexOf(to, text.indexOf(from)));
    const guide = part(npm, '**Before you start**', 'Other places it fits').trim();
    expect(guide.length).toBeGreaterThan(1000);
    expect(read('public/llms.txt')).toContain(guide);
  });

  it('agents are told, wherever they read it, to say what each answer does when they wait for a person', () => {
    const flat = (path: string) => read(path).replace(/\s+/g, ' ');
    for (const path of ['src/cli/check.ts', 'src/policy/principles.ts', 'npm-package/README.md', 'public/llms.txt', 'docs/agent-workflows.md']) {
      expect(flat(path), path).toMatch(/end with one question,? and say what each answer does/i);
      expect(flat(path), path).toContain('Type yes to do it, or no to leave your files as they are.');
      expect(flat(path), path).toMatch(/need nothing from them, end by saying that, and what they can do next/);
    }
    // Short enough to read at a glance, and no question while the person is meant to be on the page.
    for (const path of ['src/cli/check.ts', 'src/policy/principles.ts', 'npm-package/README.md', 'public/llms.txt', 'docs/agent-workflows.md']) {
      expect(flat(path), path).toMatch(/five short lines at most, plus the question/);
      expect(flat(path), path).toMatch(/ask nothing yet/i);
    }
    // Each workflow says what the person will be asked, and its prompt asks the agent for plain words.
    const flows = read('docs/agent-workflows.md');
    const prompts = [...flows.matchAll(/```text\n([\s\S]*?)\n```/g)].map((m) => m[1]!);
    expect(prompts.length).toBe(5);
    for (const p of prompts) expect(p).toMatch(/I may be a designer and not a developer\. Whenever you need something from me, end with one question and say what each answer does\. When you've finished and need nothing from me, end by saying that, and what I can do next\.$/);
    expect(flows.match(/^\*\*What you'll be asked:\*\* /gm)?.length).toBe(5);
  });

  it('agents are told, wherever they read it, to let the person review the copy and to read the changes back', () => {
    for (const path of ['src/cli/check.ts', 'src/policy/principles.ts', 'npm-package/README.md', 'public/llms.txt', 'docs/agent-workflows.md']) {
      const text = read(path).replace(/\s+/g, ' ');
      expect(text, path).toContain('compare path/to/copy --with path/to/tokens --review');
      expect(text, path).toMatch(/never change a choice of (theirs|mine)( yourself)?/i);
      expect(text, path).toMatch(/Did I get this right\?|whether you got it right/);
      // A change that causes problems is corrected before the person sees it, and what they accept ends the matter.
      expect(text, path).toMatch(/If the page doesn['’]t open because your change causes new problems/);
      expect(text, path).toMatch(/(fix what (they|I) accepted|what the person accepted)/);
    }
  });

  it('agents are told, wherever they read it, to keep the originals and use a new branch', () => {
    const originals = /never overwrites? the only version of the originals/i;
    for (const path of ['src/cli/check.ts', 'src/policy/principles.ts', 'npm-package/README.md', 'public/llms.txt', 'docs/agent-workflows.md']) {
      const text = read(path).replace(/\s+/g, ' ');
      expect(text, path).toMatch(originals);
      expect(text, path).toMatch(/start (a|one) new branch/);
      expect(text, path).toMatch(/Push only if they ask/);
      expect(text, path).toMatch(/only if the person tells you to/);
    }
    // Every workflow prompt that has an agent change tokens says it too; the CI and build ones forbid changing them.
    const prompts = [...read('docs/agent-workflows.md').matchAll(/```text\n([\s\S]*?)\n```/g)].map((m) => m[1]!);
    for (const p of prompts) expect(p).toMatch(/any token file/.test(p) ? /Don't change the check's settings or any token file/ : originals);
  });

  it('the example configuration uses checks and levels that exist', () => {
    const { policy } = JSON.parse(read('dtsanity.config.example.json')) as { policy: Record<string, string> };
    for (const [id, level] of Object.entries(policy)) {
      expect(RULES.map((r) => r.id)).toContain(id);
      expect(LEVELS).toContain(level);
    }
  });
});
