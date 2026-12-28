import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Draft, HandedBack, PageLine } from '../io/comparison';
import type { RawFile } from './baseline';
import { openLine, type Line } from './line';
import { hashOf, keptIn } from './originals';

/**
 * Waiting for the person's version of an agent's changes: `dtsanity compare … --review`, over the line in line.ts.
 *
 * What the person has done so far is kept beside the originals `fix` keeps (see originals.ts). If the command is cut
 * off, as agents' tools do after a while, running it again on the same files takes up the review where it was.
 */

interface Kept {
  /** This review, apart from any other: a page that is still open on it knows it by this. */
  run: string;
  /** Which files it was about: another version of them is another review. */
  about: string;
  draft: Draft;
}

export interface Review {
  /** The page to serve, given what was done so far. */
  page: (draft: Draft, line: PageLine) => string;
  /** Names of the files that may be handed back. */
  names: ReadonlySet<string>;
  /** What identifies the versions under review. */
  about: string;
  /** Called once listening, with where the page is seen. */
  ready: (address: string, found: Line['found']) => void;
}

/** One folder's review, by its real path. */
const placeOf = (dir: string) => join(dirname(keptIn()), 'review', `${hashOf(realpathSync(dir)).slice(0, 24)}.json`);

const isTexts = (x: unknown, names: ReadonlySet<string>): x is RawFile[] =>
  Array.isArray(x) && x.every((f) => !!f && typeof f === 'object' && typeof (f as RawFile).name === 'string' && typeof (f as RawFile).text === 'string' && names.has((f as RawFile).name));

/** Serve the page and wait until the person hands their version back. */
export async function review(dir: string, { page, names, about, ready }: Review): Promise<HandedBack> {
  const place = placeOf(dir);
  let kept: Kept | undefined;
  try {
    const x = JSON.parse(readFileSync(place, 'utf8')) as Kept;
    if (x.about === about && /^[0-9a-f]{32}$/.test(x.run) && isTexts(x.draft, names)) kept = x;
  } catch {
    // None, or not readable: a new review.
  }
  const state: Kept = kept ?? { run: randomBytes(16).toString('hex'), about, draft: [] };
  const save = () => {
    try {
      mkdirSync(dirname(place), { recursive: true, mode: 0o700 });
      // Readable by this user only: it holds their tokens.
      writeFileSync(place, JSON.stringify(state), { mode: 0o600 });
    } catch {
      // The review works without it; only taking it up again doesn't.
    }
  };
  save();

  let done: (x: HandedBack) => void;
  const answer = new Promise<HandedBack>((resolve) => (done = resolve));
  const line = await openLine({
    page: (x) => page(state.draft, x),
    run: state.run,
    post: (what, body, answered) => {
      if (what !== 'draft' && what !== 'done') return 404;
      const { files, notes } = body as { files?: unknown; notes?: unknown };
      if (!isTexts(files, names)) return 400;
      if (what === 'draft') {
        state.draft = files;
        save();
      } else {
        // Answered first, so the page can say it arrived.
        void answered.then(() => done({ files, notes: Array.isArray(notes) ? notes.filter((n): n is string => typeof n === 'string') : [] }));
      }
      return 200;
    },
  });
  ready(line.address, line.found);
  const result = await answer;
  await line.close();
  return result;
}

/** The review is over and its result is written: nothing is left to take up again. */
export function endReview(dir: string) {
  const place = placeOf(dir);
  if (existsSync(place)) rmSync(place, { force: true });
}

/** How a change came to the page so far: how often the agent was sent back, and what the person accepted before. */
export interface Rounds {
  /** The original it is measured against: another one starts over. */
  about: string;
  sent: number;
  /** The copy it was last sent back with. */
  copy?: string;
  /** New problems the person saw and kept, by their hash: no reason to send the agent back again. */
  accepted: string[];
}
const roundsPlace = (dir: string) => placeOf(dir).replace(/\.json$/, '.rounds.json');

export function roundsOf(dir: string, about: string): Rounds {
  try {
    const x = JSON.parse(readFileSync(roundsPlace(dir), 'utf8')) as Rounds;
    if (x.about === about && typeof x.sent === 'number' && Array.isArray(x.accepted)) return x;
  } catch {
    // None, or not readable: the first round.
  }
  return { about, sent: 0, accepted: [] };
}

export function keepRounds(dir: string, rounds: Rounds) {
  const place = roundsPlace(dir);
  try {
    mkdirSync(dirname(place), { recursive: true, mode: 0o700 });
    writeFileSync(place, JSON.stringify(rounds), { mode: 0o600 });
  } catch {
    // Not kept, the agent is sent back once more than it should be; running the command again still opens the page.
  }
}

/** Handed back: the next change starts its own rounds, knowing what the person accepted. */
export function endRounds(dir: string, about: string, accepted: string[]) {
  if (accepted.length) keepRounds(dir, { about, sent: 0, accepted });
  else rmSync(roundsPlace(dir), { force: true });
}
