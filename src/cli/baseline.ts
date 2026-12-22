import { execFileSync } from 'node:child_process';
import { sep } from 'node:path';

/**
 * A folder's token files as a git commit holds them, for "compare". Only reads
 * the repository: nothing is checked out, and the files on disk stay as they are.
 */

export interface RawFile {
  name: string;
  text: string;
}

const git = (dir: string, args: string[], input?: string): Buffer =>
  execFileSync('git', ['-C', dir, ...args], { input: input ?? '', stdio: ['pipe', 'pipe', 'ignore'], maxBuffer: 1024 * 1024 * 1024 });

/** The commit a revision names ("HEAD", a branch, a tag), in full; none outside a repository or when it doesn't exist. */
export function commitOf(dir: string, revision: string): string | undefined {
  try {
    // An option can't pass for a revision.
    if (revision.startsWith('-')) return undefined;
    return git(dir, ['rev-parse', '--verify', '--quiet', `${revision}^{commit}`]).toString().trim() || undefined;
  } catch {
    return undefined;
  }
}

/** Whether git runs here and the folder is in a repository. */
export function inRepository(dir: string): boolean {
  try {
    return git(dir, ['rev-parse', '--is-inside-work-tree']).toString().trim() === 'true';
  } catch {
    return false;
  }
}

/** The files under `dir` in a commit that `wanted` keeps, named from `dir` as they are on disk. */
export function filesAt(dir: string, commit: string, wanted: (path: string) => boolean): RawFile[] {
  // "<mode> <type> <id>\t<path>", from `dir` down. Links (mode 120000) are skipped, as on disk.
  const entries = git(dir, ['ls-tree', '-r', '-z', commit])
    .toString()
    .split('\0')
    .flatMap((line) => {
      const m = /^(\d+) blob ([0-9a-f]+)\t([\s\S]+)$/.exec(line);
      return m && m[1] !== '120000' && wanted(m[3]!) ? [{ id: m[2]!, path: m[3]! }] : [];
    });
  if (!entries.length) return [];
  // One process for them all: each answer is "<id> blob <size>\n<bytes>\n".
  const out = git(dir, ['cat-file', '--batch'], entries.map((e) => `${e.id}\n`).join(''));
  let at = 0;
  return entries.map(({ path }) => {
    const end = out.indexOf(10, at);
    const size = Number(out.toString('utf8', at, end).split(' ')[2]);
    const text = out.toString('utf8', end + 1, end + 1 + size);
    at = end + 1 + size + 1;
    return { name: path.split('/').join(sep), text };
  });
}
