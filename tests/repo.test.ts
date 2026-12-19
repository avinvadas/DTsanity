import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchRepo, parseRepoLink, tokenFilesIn } from '../src/io/repo';

/** Links to git repositories: what each points at, and which of its files are read. The host is stood in for. */

const at = (s: string) => {
  const l = parseRepoLink(s);
  return l && [l.host, l.project, l.rest.join('/'), l.file];
};

describe('a repository link', () => {
  it('is read as people copy it', () => {
    for (const s of ['https://github.com/acme/tokens', 'github.com/acme/tokens/', 'https://www.github.com/acme/tokens.git', 'git@github.com:acme/tokens.git', 'https://github.com/acme/tokens/issues']) expect([s, at(s)]).toEqual([s, ['github', 'acme/tokens', '', false]]);
    expect(at('https://github.com/acme/tokens/tree/main/src/color')).toEqual(['github', 'acme/tokens', 'main/src/color', false]);
    expect(at('https://github.com/acme/tokens/blob/main/a%20b.json')).toEqual(['github', 'acme/tokens', 'main/a b.json', true]);
    expect(at('https://gitlab.com/acme/design/tokens')).toEqual(['gitlab', 'acme/design/tokens', '', false]);
    expect(at('https://code.acme.com/design/tokens/-/tree/main/src')).toEqual(['gitlab', 'design/tokens', 'main/src', false]);
  });

  it('is refused when it isn’t one', () => {
    for (const s of ['', 'tokens', '{ "a": 1 }', 'https://github.com/acme', 'https://example.com/tokens.json', 'http://github.com/a/b', 'javascript:alert(1)', 'https://github.com/a/%E0%A4%A']) expect([s, at(s)]).toEqual([s, undefined]);
  });

  it('leaves out builds, tests and manifests of a whole repository, but not of a folder it names', () => {
    const files = ['package.json', 'README.md', 'src/color.json', 'dist/color.json', 'test/x.json', 'node_modules/a/b.json'].map((path) => ({ path }));
    expect(tokenFilesIn(files, '').map((f) => f.path)).toEqual(['src/color.json']);
    expect(tokenFilesIn(files, 'dist').map((f) => f.path)).toEqual(['src/color.json', 'dist/color.json', 'test/x.json']);
    expect(tokenFilesIn([{ path: 'dist/color.json' }], '').map((f) => f.path)).toEqual(['dist/color.json']);
  });
});

describe('reading a repository', () => {
  afterEach(() => vi.unstubAllGlobals());
  const host = (answers: Record<string, unknown>) => {
    const asked: string[] = [];
    vi.stubGlobal('fetch', async (u: string | URL, init: RequestInit) => {
      const url = String(u);
      asked.push(url);
      expect([init.credentials, init.referrerPolicy]).toEqual(['omit', 'no-referrer']);
      const body = answers[url];
      if (typeof body === 'number') return new Response('', { status: body });
      return body === undefined ? new Response('', { status: 404 }) : new Response(typeof body === 'string' ? body : JSON.stringify(body));
    });
    return asked;
  };
  const TREE = 'https://api.github.com/repos/acme/tokens/git/trees/';
  const RAW = 'https://raw.githubusercontent.com/acme/tokens/';

  it('reads each token file, named by its path', async () => {
    host({ [`${TREE}HEAD?recursive=1`]: { tree: [{ path: 'src', type: 'tree' }, { path: 'src/a.json', type: 'blob' }, { path: 'b.tokens', type: 'blob' }] }, [`${RAW}HEAD/src/a.json`]: '{}', [`${RAW}HEAD/b.tokens`]: '{ }' });
    expect(await fetchRepo('https://github.com/acme/tokens')).toEqual([
      { name: 'tokens/src/a.json', text: '{}', origin: 'url', url: `${RAW}HEAD/src/a.json` },
      { name: 'tokens/b.tokens', text: '{ }', origin: 'url', url: `${RAW}HEAD/b.tokens` },
    ]);
  });

  it('finds a branch whose name holds a slash', async () => {
    const asked = host({ [`${TREE}feat%2Fnew%3Asrc?recursive=1`]: { tree: [{ path: 'a.json', type: 'blob' }] }, [`${RAW}feat/new/src/a.json`]: '{}' });
    expect((await fetchRepo('https://github.com/acme/tokens/tree/feat/new/src')).map((r) => r.name)).toEqual(['tokens/src/a.json']);
    expect(asked[0]).toBe(`${TREE}feat%3Anew%2Fsrc?recursive=1`);
  });

  it('says why when there is nothing to read', async () => {
    const why = async (answers: Record<string, unknown>) => {
      host(answers);
      const [r] = await fetchRepo('https://github.com/acme/tokens');
      return (r as { message: string }).message;
    };
    expect(await why({})).toMatch(/Couldn't find acme\/tokens\. .*private/);
    expect(await why({ [`${TREE}HEAD?recursive=1`]: 403 })).toMatch(/limit/);
    expect(await why({ [`${TREE}HEAD?recursive=1`]: { tree: [{ path: 'README.md', type: 'blob' }] } })).toMatch(/No token files/);
    expect(await why({ [`${TREE}HEAD?recursive=1`]: { truncated: true, tree: [] } })).toMatch(/link to the folder/);
  });
});
