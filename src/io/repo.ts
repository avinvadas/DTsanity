import { fetchSource, isTokenPath, MAX_BYTES, type RawSource } from './load';
import type { LoadError } from '../state/app';

/**
 * Token files read from a link to a git repository, a folder in it or one
 * file. The browser asks the host itself (GitHub or GitLab) for the list of
 * files, then for each token file: no cookies, no referrer, nothing about
 * the page or the user. Public repositories only, since no sign-in is sent.
 */

export interface RepoLink {
  host: 'github' | 'gitlab';
  /** The host's address: gitlab.com, or a GitLab of one's own. */
  origin: string;
  /** "owner/name"; on GitLab, groups too ("group/sub/name"). */
  project: string;
  /** What follows the branch marker in the link: a branch (which may hold "/"), then a path. Empty for the whole repository. */
  rest: string[];
  /** The link is to one file. */
  file: boolean;
}

export const NOT_A_REPO = 'Please enter a link to a GitHub or GitLab repository, or to a folder in it.';

/** What a link points at, or undefined when it isn't one to a repository on a host DTsanity can read. */
export function parseRepoLink(input: string): RepoLink | undefined {
  let text = input.trim();
  // git@github.com:owner/name.git, as a clone address is copied.
  const scp = /^(?:ssh:\/\/)?git@([^:/]+)[:/](.+)$/.exec(text);
  if (scp) text = `https://${scp[1]}/${scp[2]}`;
  else if (/^(www\.)?(github|gitlab)\.com\//i.test(text)) text = `https://${text}`;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return undefined;
  }
  if (url.protocol !== 'https:') return undefined;
  const host = url.hostname.replace(/^www\./, '');
  let parts: string[];
  try {
    parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
  } catch {
    return undefined;
  }
  const bare = (name: string) => name.replace(/\.git$/, '');
  if (host === 'github.com') {
    const [owner, name, kind, ...rest] = parts;
    if (!owner || !name) return undefined;
    const inside = (kind === 'tree' || kind === 'blob') && rest.length > 0;
    return { host: 'github', origin: 'https://github.com', project: `${owner}/${bare(name)}`, rest: inside ? rest : [], file: inside && kind === 'blob' };
  }
  if (host === 'raw.githubusercontent.com') {
    const [owner, name, ...rest] = parts;
    return owner && name && rest.length > 1 ? { host: 'github', origin: 'https://github.com', project: `${owner}/${name}`, rest, file: true } : undefined;
  }
  // GitLab puts "/-/" between a project and what is in it, on its own site and on others' servers.
  const dash = parts.indexOf('-');
  if (host === 'gitlab.com' || host.startsWith('gitlab.') || (dash > 1 && /^(tree|blob|raw)$/.test(parts[dash + 1] ?? ''))) {
    const project = dash < 0 ? parts : parts.slice(0, dash);
    if (project.length < 2) return undefined;
    const kind = dash < 0 ? undefined : parts[dash + 1];
    const inside = !!kind && /^(tree|blob|raw)$/.test(kind) && parts.length > dash + 2;
    return { host: 'gitlab', origin: url.origin, project: [...project.slice(0, -1), bare(project.at(-1)!)].join('/'), rest: inside ? parts.slice(dash + 2) : [], file: inside && kind !== 'tree' };
  }
  return undefined;
}

/** Folders of a whole repository that hold copies or samples of its tokens rather than the tokens; read when a link names them. */
const NOT_SOURCE = /^(dist|build|out|lib|coverage|tests?|__tests__|__mocks__|__fixtures__|fixtures|e2e|examples?|vendor)$/i;
/** Past this, the link is to more than a token set: a folder is asked for. */
const MAX_REPO_FILES = 400;
const AT_ONCE = 8;

const encode = (path: string) => path.split('/').map(encodeURIComponent).join('/');
const ask = (url: string) => fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store', mode: 'cors' });

class RepoError extends Error {}

const refused = (res: Response, name: string) =>
  res.status === 404
    ? `Couldn't find ${name}. Check the link; a private repository can't be read from here: download it and drop the files instead.`
    : res.status === 403 || res.status === 429
      ? 'The host limits how many requests it answers, and the limit is reached for now. Try again later, or download the repository and drop the files.'
      : res.status === 401
        ? `${name} is private, so it can't be read from here. Download it and drop the files instead.`
        : `The host answered ${res.status} ${res.statusText}.`.trim();

interface Listed {
  path: string;
  size?: number;
}

/** The files under `path` at `ref`, with their paths in the repository; undefined when there is no such branch or folder. */
async function list(link: RepoLink, ref: string, path: string): Promise<Listed[] | undefined> {
  if (link.host === 'github') {
    const res = await ask(`https://api.github.com/repos/${encode(link.project)}/git/trees/${encodeURIComponent(path ? `${ref}:${path}` : ref)}?recursive=1`);
    // 422: what the name leads to isn't a folder.
    if (res.status === 404 || res.status === 422) return undefined;
    if (!res.ok) throw new RepoError(refused(res, link.project));
    const body = (await res.json()) as { truncated?: boolean; tree?: { path: string; type: string; size?: number }[] };
    if (body.truncated) throw new RepoError(`${link.project} has too many files to list. Paste the link to the folder that holds the tokens.`);
    return (body.tree ?? []).filter((x) => x.type === 'blob').map((x) => ({ path: path ? `${path}/${x.path}` : x.path, size: x.size }));
  }
  const out: Listed[] = [];
  const base = `${link.origin}/api/v4/projects/${encodeURIComponent(link.project)}/repository/tree?recursive=true&per_page=100&ref=${encodeURIComponent(ref)}${path ? `&path=${encodeURIComponent(path)}` : ''}`;
  for (let page: string | null = '1'; page; ) {
    const res: Response = await ask(`${base}&page=${page}`);
    if (res.status === 404) return undefined;
    if (!res.ok) throw new RepoError(refused(res, link.project));
    out.push(...((await res.json()) as { path: string; type: string }[]).filter((x) => x.type === 'blob').map((x) => ({ path: x.path })));
    page = res.headers.get('x-next-page');
    if (Number(page) > 60) throw new RepoError(`${link.project} has too many files to list. Paste the link to the folder that holds the tokens.`);
  }
  return out;
}

const rawUrl = (link: RepoLink, ref: string, path: string) =>
  link.host === 'github'
    ? `https://raw.githubusercontent.com/${encode(link.project)}/${encode(ref)}/${encode(path)}`
    : `${link.origin}/api/v4/projects/${encodeURIComponent(link.project)}/repository/files/${encodeURIComponent(path)}/raw?ref=${encodeURIComponent(ref)}`;

/** Of a repository's files, those that may be tokens: in a whole repository, without its builds, tests and examples, unless it has nothing else. */
export function tokenFilesIn(paths: readonly Listed[], folder: string): Listed[] {
  const named = paths.filter((x) => isTokenPath(x.path));
  if (folder) return named;
  const source = named.filter((x) => !x.path.split('/').slice(0, -1).some((d) => NOT_SOURCE.test(d)));
  return source.length ? source : named;
}

/** Every token file a repository link leads to, or one error saying why there are none. */
export async function fetchRepo(input: string): Promise<(RawSource | LoadError)[]> {
  const link = parseRepoLink(input);
  if (!link) return [{ name: input, message: NOT_A_REPO }];
  const fail = (message: string): LoadError[] => [{ name: link.project, message }];
  try {
    // A branch name can hold "/" and the link doesn't say where it ends: the shortest that exists is the one.
    const splits = link.rest.length ? link.rest.map((_, i) => ({ ref: link.rest.slice(0, i + 1).join('/'), path: link.rest.slice(i + 1).join('/') })).slice(0, 4) : [{ ref: 'HEAD', path: '' }];
    if (link.file) {
      let last: LoadError | undefined;
      for (const { ref, path } of splits.filter((x) => x.path)) {
        const got = await fetchSource(rawUrl(link, ref, path));
        if ('text' in got) return [{ ...got, name: path.split('/').at(-1)! }];
        last = got;
      }
      return fail(last?.message ?? NOT_A_REPO);
    }
    for (const { ref, path } of splits) {
      const all = await list(link, ref, path);
      if (!all) continue;
      const found = tokenFilesIn(all, path);
      if (!found.length) return fail('No token files (.json, .json5, .jsonc or .tokens) at this link.');
      if (found.length > MAX_REPO_FILES) return fail(`${found.length.toLocaleString('en-US')} JSON files at this link, too many for a token set. Paste the link to the folder that holds the tokens.`);
      const top = link.project.split('/').at(-1)!;
      const out: (RawSource | LoadError)[] = new Array(found.length);
      let next = 0;
      const work = async () => {
        while (next < found.length) {
          const i = next++;
          const f = found[i]!;
          const name = `${top}/${f.path}`;
          out[i] = (f.size ?? 0) > MAX_BYTES ? { name, message: 'The file is larger than the 50 MB limit.' } : { ...(await fetchSource(rawUrl(link, ref, f.path))), name };
        }
      };
      await Promise.all(Array.from({ length: Math.min(AT_ONCE, found.length) }, work));
      return out;
    }
    return fail(`Couldn't find ${link.rest.length ? 'that branch or folder in ' : ''}${link.project}. Check the link; a private repository can't be read from here: download it and drop the files instead.`);
  } catch (err) {
    return fail(err instanceof RepoError ? err.message : `Couldn't reach ${new URL(link.origin).hostname}. Check your connection, or download the repository and drop the files.`);
  }
}
