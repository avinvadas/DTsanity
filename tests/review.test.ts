import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createHmac } from 'node:crypto';
import { get } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'esbuild';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { exportText } from '../src/io/export';
import { parseSource } from '../src/io/load';
import { DEFAULT_SETTINGS } from '../src/model/defaults';
import type { SourceFile } from '../src/model/types';
import { addFiles, applyEdits, clearAll, restoreTexts, store } from '../src/state/app';
import { changedOf } from '../src/state/changed';
import { baselineOf } from '../src/state/compare';
import { humanChanges } from '../src/state/decisions';
import { unseenChanges } from '../src/state/unseen';
import { choose, decisionOn, reviewCounts, sourceOf } from '../src/state/review';

/** Going through an agent's changes: three versions of the files, and the hand-back between the page and the command. */

const color = (hex: string) => ({ colorSpace: 'srgb', components: [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255), hex });
const set = (o: { red?: string; dark?: string; text?: string; line?: string } = {}) =>
  JSON.stringify(
    {
      $type: 'color',
      base: { red: { $value: color(o.red ?? '#cc0000') }, white: { $value: color('#ffffff') }, blue: { $value: color('#0044cc') } },
      text: {
        danger: { $value: o.text ?? '{base.red}', ...(o.dark ? { $extensions: { mode: { light: o.text ?? '{base.red}', dark: o.dark } } } : { $extensions: { mode: { light: o.text ?? '{base.red}' } } }) },
        note: { $value: '{text.danger}' },
        link: { $value: o.line ?? '{base.blue}' },
      },
      bg: { page: { $value: '{base.white}', $extensions: { mode: { light: '{base.white}', dark: '{base.white}' } } } },
    },
    null,
    2,
  );
const file = (text: string) => [{ name: 'tokens.json', text }];
function start(original: string, agents: string) {
  clearAll();
  store.set({ baseline: { ...baselineOf('the original', file(original), DEFAULT_SETTINGS), review: true } });
  addFiles([parseSource({ name: 'tokens.json', text: agents, origin: 'file' }, DEFAULT_SETTINGS) as SourceFile]);
}
const now = () => exportText(store.get().files[0]!);
const theme = (name: string) => store.get().themeModels.findIndex((m) => m.theme.name === name);

describe('a choice', () => {
  it('puts the original back exactly, and the agent’s again', () => {
    start(set(), set({ red: '#ff6666' }));
    expect(sourceOf(store.get(), 'text.note', 0)).toBe('base.red');
    expect(decisionOn(store.get(), 'base.red', 0)).toMatchObject({ choice: 'agent', agents: true, added: false });
    choose(store.get(), 'base.red', 0, 'original');
    expect(JSON.parse(now())).toEqual(JSON.parse(set()));
    expect(decisionOn(store.get(), 'base.red', 0).choice).toBe('original');
    // Still listed, so the choice can be taken back.
    expect(changedOf(store.get()).tokens.has('text.note')).toBe(true);
    choose(store.get(), 'base.red', 0, 'agent');
    expect(JSON.parse(now())).toEqual(JSON.parse(set({ red: '#ff6666' })));
  });

  it('is made for one theme where that theme has its own value, and takes away what the agent added', () => {
    start(set(), set({ dark: '{base.blue}' }));
    const dark = theme('dark');
    expect(dark).toBeGreaterThanOrEqual(0);
    expect(sourceOf(store.get(), 'text.danger', theme('light'))).toBeUndefined();
    choose(store.get(), 'text.danger', dark, 'original');
    expect(JSON.parse(now())).toEqual(JSON.parse(set()));
  });

  it('counts what was kept, put back and changed besides, and survives being cut off', () => {
    start(set(), set({ red: '#ff6666', dark: '{base.blue}' }));
    expect(reviewCounts(store.get())).toMatchObject({ changed: 2, kept: 2, back: 0, adjusted: 0, own: 0 });
    choose(store.get(), 'base.red', 0, 'original');
    applyEdits('mine', [{ fileId: store.get().files[0]!.id, path: ['text', 'link', '$value'], value: '{base.red}' }]);
    expect(reviewCounts(store.get())).toMatchObject({ changed: 2, kept: 1, back: 1, own: 1 });
    const draft = now();
    start(set(), set({ red: '#ff6666', dark: '{base.blue}' }));
    restoreTexts('so far', new Map([['tokens.json', draft]]));
    expect(now()).toBe(draft);
    expect(reviewCounts(store.get())).toMatchObject({ changed: 2, kept: 1, back: 1, own: 1 });
  });
});

describe('the list the agent reads back', () => {
  it('says what was put back, adjusted and changed besides, by the files and not the clicks', () => {
    clearAll();
    const x = humanChanges(file(set()), file(set({ red: '#ff6666', dark: '{base.blue}' })), file(set({ red: '#cc0000', dark: '{base.white}', line: '{base.red}' })), DEFAULT_SETTINGS);
    const of = (id: string) => x.list.filter((c) => c.id === id);
    expect(of('base.red')).toEqual([{ id: 'base.red', kind: 'back', was: '#ff6666', now: '#cc0000', themes: [] }]);
    expect(of('text.danger')).toEqual([{ id: 'text.danger', kind: 'adjusted', was: '#0044cc (base.blue)', now: '#ffffff (base.white)', themes: ['dark'] }]);
    expect(of('text.link')).toMatchObject([{ kind: 'own' }]);
    expect(x).toMatchObject({ proposed: 2, kept: 0, followers: 1, rewritten: [] });
  });

  it('counts a token as kept where the agent changed it, though the person changed it in another theme', () => {
    const x = humanChanges(file(set()), file(set({ dark: '{base.blue}' })), file(set({ dark: '{base.blue}', text: '{base.white}' })), DEFAULT_SETTINGS);
    expect(x).toMatchObject({ proposed: 1, kept: 1 });
    expect(x.list).toMatchObject([{ id: 'text.danger', kind: 'own', themes: ['light'] }]);
    start(set(), set({ dark: '{base.blue}' }));
    applyEdits('mine', [{ fileId: store.get().files[0]!.id, path: ['text', 'danger', '$extensions', 'mode', 'light'], value: '{base.white}' }]);
    expect(reviewCounts(store.get())).toMatchObject({ changed: 1, kept: 1, adjusted: 0, own: 1 });
  });

  it('is empty when everything was kept', () => {
    const agents = file(set({ red: '#ff6666' }));
    expect(humanChanges(file(set()), agents, agents, DEFAULT_SETTINGS)).toEqual({ proposed: 1, kept: 1, list: [], followers: 0, rewritten: [] });
  });
});

describe('themes no view shows', () => {
  /** Themes come from the files' names; the button also holds a value for one that has no file. */
  const button = (o: { dark?: string; other?: unknown }) => JSON.stringify({ $type: 'color', button: { text: { $value: '{base.red}', $extensions: { 'x.overrides': { dark: o.dark ?? '{base.red}', 'dark-tritanopia': o.other ?? '{base.red}' } } } } });
  const base = (name: string) => ({ name, text: JSON.stringify({ $type: 'color', base: { red: { $value: color('#cc0000') }, pink: { $value: color('#ff6666') } } }) });
  const files = (text: string) => [base('light.json'), base('dark.json'), { name: 'button.json', text }];
  const seen = (was: string, is: string) => {
    clearAll();
    store.set({ baseline: baselineOf('the original', files(was), DEFAULT_SETTINGS) });
    addFiles(files(is).map((f) => parseSource({ ...f, origin: 'file' }, DEFAULT_SETTINGS) as SourceFile));
    return unseenChanges(store.get());
  };

  it('are named when a change reaches them, with the tokens', () => {
    expect(seen(button({}), button({ other: '{base.pink}' }))).toEqual({ themes: ['dark-tritanopia'], tokens: ['button.text'] });
    expect(store.get().themes.map((t) => t.name).sort()).toEqual(['dark', 'light']);
  });

  it('are left out when the change is on screen, or only written another way', () => {
    expect(seen(button({}), button({ dark: '{base.pink}' }))).toEqual({ themes: [], tokens: [] });
    expect(seen(button({ other: color('#cc0000') }), button({ other: { ...color('#cc0000'), hex: '#CC0000' } }))).toEqual({ themes: [], tokens: [] });
  });
});

describe.skipIf(process.platform === 'win32')('compare --review', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dtsanity-review-'));
  const cli = join(dir, 'dtsanity.mjs');
  const running: ChildProcess[] = [];
  beforeAll(async () => {
    await build({ entryPoints: ['src/cli/check.ts'], bundle: true, platform: 'node', format: 'esm', target: 'node18', outfile: cli, define: { __VERSION__: '"t"', __PACKAGE__: '""' }, logLevel: 'error' });
    writeFileSync(join(dir, 'compare.html'), '<head><!-- tt:comparison --></head>');
    // Stands in for the browser: nothing is opened.
    mkdirSync(join(dir, 'bin'));
    for (const name of ['open', 'xdg-open', 'osascript']) writeFileSync(join(dir, 'bin', name), `#!/bin/sh\necho ${name} >> "$DTSANITY_HOME/opened"\n`, { mode: 0o755 });
  });
  afterEach(() => running.splice(0).forEach((p) => p.kill()));

  function folders(agents: string) {
    const at = mkdtempSync(join(dir, 'case-'));
    for (const [name, text] of [['tokens', set()], ['copy', agents]] as const) {
      mkdirSync(join(at, name));
      writeFileSync(join(at, name, 'tokens.json'), text);
    }
    return at;
  }
  async function begin(at: string) {
    const p = spawn(process.execPath, [cli, 'compare', 'copy', '--with', 'tokens', '--review'], { cwd: at, env: { ...process.env, PATH: `${join(dir, 'bin')}:${process.env.PATH}`, DTSANITY_HOME: join(at, 'home') } });
    running.push(p);
    let out = '';
    const ended = new Promise<number | null>((r) => p.on('close', r));
    const address = await new Promise<string>((r) => {
      const read = (x: Buffer) => {
        out += String(x);
        const m = /http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{32}\//.exec(out);
        if (m) r(m[0]);
      };
      p.stdout.on('data', read);
      p.stderr.on('data', read);
    });
    const send = (what: string, body: unknown, headers: Record<string, string> = {}) =>
      fetch(address + what, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', origin: new URL(address).origin, ...headers } }).then((r) => r.status);
    return { p, address, ended, send, out: () => out };
  }

  it('waits, writes the person’s version to the copy only, and lists what they changed', async () => {
    const at = folders(set({ red: '#ff6666' }));
    const r = await begin(at);
    expect(await (await fetch(r.address)).text()).toContain('"review":{"draft":[]}');
    expect(await r.send('done', { files: [{ name: 'tokens.json', text: set() }], notes: [] })).toBe(200);
    expect(await r.ended).toBe(0);
    expect(readFileSync(join(at, 'copy/tokens.json'), 'utf8')).toBe(set());
    expect(readFileSync(join(at, 'tokens/tokens.json'), 'utf8')).toBe(set());
    expect(r.out()).toContain('Put back to the original: 1 token');
    expect(r.out()).toContain('base.red: #ff6666 → #cc0000');
    expect(readdirSync(join(at, 'home/review'))).toEqual([]);
  }, 30_000);

  it('refuses other sites, other addresses and other files', async () => {
    const at = folders(set({ red: '#ff6666' }));
    const r = await begin(at);
    const origin = new URL(r.address).origin;
    expect((await fetch(`${origin}/${'0'.repeat(32)}/`)).status).toBe(404);
    const byName = await new Promise<number>((done) => get(r.address, { headers: { host: 'evil.test' } }, (x) => (x.resume(), done(x.statusCode!))));
    expect(byName).toBe(403);
    const files = [{ name: 'tokens.json', text: '{}' }];
    expect(await r.send('done', { files }, { origin: 'https://evil.test' })).toBe(403);
    expect(await r.send('done', { files }, { 'content-type': 'text/plain' })).toBe(403);
    expect(await r.send('done', { files: [{ name: '../tokens/tokens.json', text: '{}' }] })).toBe(400);
    expect(readFileSync(join(at, 'copy/tokens.json'), 'utf8')).toBe(set({ red: '#ff6666' }));
  }, 30_000);

  it('carries on after being cut off, and loses nothing when the copy changed meanwhile', async () => {
    const at = folders(set({ red: '#ff6666' }));
    const first = await begin(at);
    expect(await first.send('draft', { files: [{ name: 'tokens.json', text: set({ red: '#990000' }) }] })).toBe(200);
    first.p.kill();
    expect(await first.ended).toBe(143);
    // Taking it up again is the agent's to do, and it is told so.
    expect(first.out()).toMatch(/stopped before the person handed back[\s\S]*For the agent, next:\s+Run the same command again/);
    const again = await begin(at);
    expect(again.address).toBe(first.address);
    expect(await (await fetch(again.address)).text()).toContain('#990000');
    writeFileSync(join(at, 'copy/tokens.json'), set({ red: '#00ff00' }));
    await again.send('done', { files: [{ name: 'tokens.json', text: set({ red: '#990000' }) }], notes: [] });
    expect(await again.ended).toBe(2);
    expect(readFileSync(join(at, 'copy/tokens.json'), 'utf8')).toBe(set({ red: '#00ff00' }));
    const saved = /version is saved in (\S+)/.exec(again.out())![1]!;
    expect(readFileSync(join(saved, 'tokens.json'), 'utf8')).toBe(set({ red: '#990000' }));
  }, 30_000);

  /** A page left open: it asks for as long as it takes, and is told what to do. */
  async function openTab(address: string, query: string) {
    for (let i = 0; i < 60; i++) {
      const x = await fetch(`${address}waiting?${query}`).then((r) => r.json() as Promise<{ here?: true; next?: true }>, () => undefined);
      if (x) return x;
      await new Promise((r) => setTimeout(r, 50));
    }
    return undefined;
  }
  const lineOf = (html: string) => JSON.parse(/"line":(\{[^}]*\})/.exec(html)![1]!) as { run: string; secret: string };
  const opened = (at: string) => readFileSync(join(at, 'home/opened'), 'utf8').trim().split('\n');

  it('shows the next comparison in the tab that is open, and only in one', async () => {
    const at = folders(set({ red: '#ff6666' }));
    const first = await begin(at);
    const was = lineOf(await (await fetch(first.address)).text());
    const nonce = 'ab'.repeat(16);
    const { proof } = (await (await fetch(new URL(`/hello?n=${nonce}`, first.address))).json()) as { proof: string };
    expect(proof).toBe(createHmac('sha256', Buffer.from(was.secret, 'hex')).update(nonce).digest('hex'));
    await first.send('done', { files: [], notes: [] });
    expect(await first.ended).toBe(0);

    const second = begin(at);
    expect(await openTab(first.address, `run=${was.run}&tab=one&free=1`)).toEqual({ next: true });
    expect(await openTab(first.address, `run=${was.run}&tab=two&free=1`)).toEqual({});
    expect(lineOf(await (await fetch(first.address)).text()).run).not.toBe(was.run);
    const r = await second;
    expect(r.address).toBe(first.address);
    expect(r.out()).toContain('Shown in the DTsanity tab that is already open');
    expect(opened(at).filter((x) => x !== 'osascript')).toHaveLength(1);
  }, 30_000);

  it('leaves a tab alone that holds choices not handed back, and opens another', async () => {
    const at = folders(set({ red: '#ff6666' }));
    const first = await begin(at);
    const was = lineOf(await (await fetch(first.address)).text());
    await first.send('done', { files: [], notes: [] });
    await first.ended;
    const second = begin(at);
    expect(await openTab(first.address, `run=${was.run}&tab=one&free=0`)).toEqual({});
    expect((await second).out()).toContain('Opening in your browser');
    // Too late now: the new tab has it.
    expect(await openTab(first.address, `run=${was.run}&tab=one&free=1`)).toEqual({});
  }, 30_000);

  /** A button whose label is dark enough or not, in a set where that is a pair. */
  const button = (label: string, link = '#0044cc') =>
    JSON.stringify({ $type: 'color', base: { ink: { $value: color(label) }, white: { $value: color('#ffffff') }, blue: { $value: color(link) } }, button: { text: { $value: '{base.ink}' }, background: { $value: '{base.white}' } }, link: { text: { $value: '{base.blue}' }, background: { $value: '{base.white}' } } });
  function buttons(agents: string) {
    const at = folders(agents);
    writeFileSync(join(at, 'tokens/tokens.json'), button('#222222'));
    return at;
  }
  const write = (at: string, text: string) => writeFileSync(join(at, 'copy/tokens.json'), text);
  async function sentBack(at: string) {
    const p = spawn(process.execPath, [cli, 'compare', 'copy', '--with', 'tokens', '--review'], { cwd: at, env: { ...process.env, PATH: `${join(dir, 'bin')}:${process.env.PATH}`, DTSANITY_HOME: join(at, 'home') } });
    running.push(p);
    let out = '';
    p.stdout.on('data', (x) => (out += String(x)));
    return { code: await new Promise((r) => p.on('close', r)), out };
  }

  it('sends a change that causes new problems back to the agent, twice at most', async () => {
    const at = buttons(button('#aaaaaa'));
    const first = await sentBack(at);
    expect(first.code).toBe(1);
    expect(first.out).toContain('Findings: 0 solved · 1 new · 0 still open');
    expect(first.out).toMatch(/Not opened yet: this change causes 1 problem, new or worse than before\.\n {2}Low text contrast: button\.text on button\.background · 2\.32, needs 4\.5/);
    expect(first.out).toContain('correction 1 of 2');
    write(at, button('#999999'));
    expect((await sentBack(at)).out).toContain('correction 2 of 2');
    write(at, button('#888888'));
    const r = await begin(at);
    expect(r.out()).toContain('New or worse since the original:');
  }, 30_000);

  it('opens for a problem the agent can’t avoid, and tells it what the person accepted', async () => {
    const at = buttons(button('#aaaaaa', '#cccccc'));
    expect((await sentBack(at)).code).toBe(1);
    // The same copy again: it can't be avoided, or was asked for.
    const r = await begin(at);
    await r.send('done', { files: [{ name: 'tokens.json', text: button('#aaaaaa') }], notes: [] });
    expect(await r.ended).toBe(0);
    expect(r.out()).toContain('New, caused by the agent and accepted by the person: 1\n  Low text contrast: button.text');
    expect(r.out()).toContain("New, from the person's own choices: 0");
    expect(r.out()).toMatch(/Don't fix what is still open, or what they accepted, unless they ask/);
    // Accepted: the next round doesn't stop at it.
    write(at, button('#aaaaaa', '#0033aa'));
    expect((await begin(at)).out()).toContain('1 new');
  }, 30_000);

  it('sends back a file the change left unreadable', async () => {
    const at = buttons(button('#222222'));
    writeFileSync(join(at, 'tokens/more.json'), button('#222222'));
    writeFileSync(join(at, 'copy/more.json'), '{ "a": ');
    const r = await sentBack(at);
    expect(r.code).toBe(1);
    expect(r.out).toContain("Can't be read anymore: more.json");
  }, 30_000);
});
