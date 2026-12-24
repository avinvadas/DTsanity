import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

/**
 * The files `fix` is about to write, kept as they were so `undo` can bring them back, with or
 * without git. They are kept on this computer, outside the tokens folder: a copy inside it would
 * be read as tokens, by DTsanity and by whatever builds them.
 */

/** How many fixes of one folder can be undone, one after the other. */
const KEPT = 10;

export interface Originals {
  /** Where this record is. */
  file: string;
  /** When the fix ran. */
  at: string;
  files: { name: string; original: Buffer; /** What fix wrote, by its hash. */ written: string }[];
}

export const hashOf = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');

/** Where every folder's originals are kept: `.dtsanity/undo` in the user's own folder, or in DTSANITY_HOME. */
export const keptIn = () => join(process.env.DTSANITY_HOME ? resolve(process.env.DTSANITY_HOME) : join(homedir(), '.dtsanity'), 'undo');
/** One folder's originals, by its real path, however it was named. */
const placeOf = (dir: string) => join(keptIn(), hashOf(realpathSync(dir)).slice(0, 24));

const recordsOf = (place: string): string[] => {
  try {
    return readdirSync(place).filter((n) => /^\d{6}\.json$/.test(n)).sort();
  } catch {
    return [];
  }
};

/** Keep files as they are before a fix writes them. Throws when they can't be kept, or don't read back the same. */
export function keepOriginals(dir: string, files: { name: string; original: Buffer; text: string }[]): string {
  const place = placeOf(dir);
  mkdirSync(place, { recursive: true, mode: 0o700 });
  const earlier = recordsOf(place);
  const file = join(place, `${String(Number(earlier.at(-1)?.slice(0, 6) ?? 0) + 1).padStart(6, '0')}.json`);
  const data = JSON.stringify({
    folder: realpathSync(dir),
    at: new Date().toISOString(),
    files: files.map((f) => ({ name: f.name, original: f.original.toString('base64'), written: hashOf(f.text) })),
  });
  // Readable by this user only: it holds their tokens.
  writeFileSync(file, data, { mode: 0o600, flag: 'wx' });
  if (readFileSync(file, 'utf8') !== data) throw new Error('the copy differs from the files');
  for (const n of earlier.slice(0, Math.max(0, earlier.length + 1 - KEPT))) rmSync(join(place, n), { force: true });
  return file;
}

/** The originals of the folder's last fix that hasn't been undone. */
export function lastOriginals(dir: string): Originals | undefined {
  const place = placeOf(dir);
  const name = recordsOf(place).at(-1);
  if (!name) return undefined;
  const file = join(place, name);
  const data = JSON.parse(readFileSync(file, 'utf8')) as { at: string; files: { name: string; original: string; written: string }[] };
  return { file, at: data.at, files: data.files.map((f) => ({ ...f, original: Buffer.from(f.original, 'base64') })) };
}

/** Forget a fix, once it is undone or was never written. */
export const forget = (file: string) => rmSync(file, { force: true });
