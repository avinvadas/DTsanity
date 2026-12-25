import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, join } from 'node:path';
import type { Draft, HandedBack } from '../io/comparison';
import type { RawFile } from './baseline';
import { hashOf, keptIn } from './originals';

/**
 * The private line between the comparison page and `dtsanity compare … --review`, for as long as the review lasts.
 *
 * It listens on this computer only (127.0.0.1), at an address with a random key in it that other pages can't know,
 * and answers no page but its own. Nothing goes further than this computer.
 *
 * What the person has done so far is kept beside the originals `fix` keeps (see originals.ts). If the command is cut
 * off, as agents' tools do after a while, running it again on the same files takes up the review where it was.
 */

const MAX_BYTES = 256 * 1024 * 1024;
/** How long to wait for a page left open by a command that was cut off, before another one is opened. */
const STILL_OPEN_MS = 2500;

interface Kept {
  port: number;
  key: string;
  /** Which files it was about: another version of them is another review. */
  about: string;
  draft: Draft;
}

export interface Review {
  /** The page to serve, given what was done so far. */
  page: (draft: Draft) => string;
  /** Names of the files that may be handed back. */
  names: ReadonlySet<string>;
  /** What identifies the versions under review. */
  about: string;
  /** Called once listening: `resumed` when a page is still open on it. */
  ready: (address: string, resumed: boolean) => void;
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
    if (x.about === about && /^[0-9a-f]{32}$/.test(x.key) && isTexts(x.draft, names)) kept = x;
  } catch {
    // None, or not readable: a new review.
  }
  const state: Kept = kept ?? { port: 0, key: randomBytes(16).toString('hex'), about, draft: [] };
  const save = () => {
    try {
      mkdirSync(dirname(place), { recursive: true, mode: 0o700 });
      // Readable by this user only: it holds their tokens.
      writeFileSync(place, JSON.stringify(state), { mode: 0o600 });
    } catch {
      // The review works without it; only taking it up again doesn't.
    }
  };

  let done: (x: HandedBack) => void;
  const answer = new Promise<HandedBack>((resolve) => (done = resolve));
  let seen: () => void = () => {};

  const server = createServer((req, res) => void handle(req, res).catch(() => reply(res, 400)));
  const reply = (res: ServerResponse, status: number, body = '', type = 'application/json') => {
    if (res.headersSent) return;
    res.writeHead(status, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY' });
    res.end(body);
  };
  async function handle(req: IncomingMessage, res: ServerResponse) {
    const host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
    // By its number only: a name made to point here (DNS rebinding) is turned away.
    if (req.headers.host !== host) return reply(res, 403);
    const [, key = '', what = ''] = (req.url ?? '').split('/');
    const [a, b] = [Buffer.from(key), Buffer.from(state.key)];
    if (a.length !== b.length || !timingSafeEqual(a, b)) return reply(res, 404);
    if (req.method === 'GET' && what === '') return reply(res, 200, page(state.draft), 'text/html');
    if (req.method === 'GET' && what === 'waiting') {
      seen();
      return reply(res, 200, '{}');
    }
    if (req.method !== 'POST' || (what !== 'draft' && what !== 'done')) return reply(res, 404);
    if (req.headers.origin !== `http://${host}` || !req.headers['content-type']?.startsWith('application/json')) return reply(res, 403);
    const parts: Buffer[] = [];
    let size = 0;
    for await (const part of req) {
      size += (part as Buffer).length;
      if (size > MAX_BYTES) return reply(res, 413);
      parts.push(part as Buffer);
    }
    const body = JSON.parse(Buffer.concat(parts).toString('utf8')) as { files?: unknown; notes?: unknown };
    if (!isTexts(body.files, names)) return reply(res, 400);
    if (what === 'draft') {
      state.draft = body.files;
      save();
      return reply(res, 200, '{}');
    }
    const notes = Array.isArray(body.notes) ? body.notes.filter((n): n is string => typeof n === 'string') : [];
    // Answered first, so the page can say it arrived.
    res.once('finish', () => done({ files: body.files as RawFile[], notes }));
    return reply(res, 200, '{}');
  }

  const listen = (port: number) =>
    new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, '127.0.0.1', () => (server.off('error', reject), resolve()));
    });
  // The same address as before, where it is free: a page still open there carries on.
  await listen(state.port).catch(() => listen(0));
  const { port } = server.address() as AddressInfo;
  const same = !!kept && port === state.port;
  state.port = port;
  save();
  const resumed = same && (await Promise.race([new Promise<boolean>((resolve) => (seen = () => resolve(true))), new Promise<boolean>((resolve) => setTimeout(() => resolve(false), STILL_OPEN_MS))]));
  ready(`http://127.0.0.1:${port}/${state.key}/`, resumed);

  const result = await answer;
  server.close();
  server.closeAllConnections?.();
  return result;
}

/** The review is over and its result is written: nothing is left to take up again. */
export function endReview(dir: string) {
  const place = placeOf(dir);
  if (existsSync(place)) rmSync(place, { force: true });
}
