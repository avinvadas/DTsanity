import { spawn } from 'node:child_process';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { dirname, join } from 'node:path';
import type { PageLine } from '../io/comparison';
import { keptIn } from './originals';

/**
 * The private line between the comparison page and the command that shows it.
 *
 * It listens on this computer only (127.0.0.1), at an address with a random key in it that other pages can't know,
 * and answers no page but its own. Nothing goes further than this computer.
 *
 * The address stays the same from one comparison to the next, and a page left open asks there whether there is
 * another one to show (see src/ui/line.ts): so one tab serves them all. Between comparisons nothing listens. Whatever
 * else might answer there then can't pass for DTsanity: the page first asks for a proof made with a secret it was given.
 */

const MAX_BYTES = 256 * 1024 * 1024;
/** How long an open page has to say it is there: it asks every 1.5 seconds. */
const STILL_OPEN_MS = 3000;
/** How long a page may take to load once it was asked for. */
const LOAD_MS = 20_000;

interface Kept {
  port: number;
  key: string;
  secret: string;
}

const placeOf = () => join(dirname(keptIn()), 'line.json');
function keptLine(): Kept | undefined {
  try {
    const x = JSON.parse(readFileSync(placeOf(), 'utf8')) as Kept;
    return Number.isInteger(x.port) && x.port > 0 && x.port < 65536 && /^[0-9a-f]{32}$/.test(x.key) && /^[0-9a-f]{64}$/.test(x.secret) ? x : undefined;
  } catch {
    return undefined;
  }
}
function keep(x: Kept) {
  try {
    mkdirSync(dirname(placeOf()), { recursive: true, mode: 0o700 });
    writeFileSync(placeOf(), JSON.stringify(x), { mode: 0o600 });
  } catch {
    // It works without; the next comparison only opens a tab of its own.
  }
}

const proofOf = (secret: string, nonce: string) => createHmac('sha256', Buffer.from(secret, 'hex')).update(nonce).digest('hex');
const within = (ms: number, x: Promise<unknown>) => Promise.race([x.then(() => true), new Promise<boolean>((resolve) => setTimeout(() => resolve(false), ms).unref())]);

export interface Served {
  /** The page, given what it needs to stay in touch. */
  page: (line: PageLine) => string;
  /** This comparison, apart from any other. */
  run: string;
  /** What the page may send, for a review: the status to answer with. */
  post?: (what: string, body: unknown, answered: Promise<void>) => number;
}

export interface Line {
  address: string;
  /** Where the page is seen: a tab that already shows this comparison, one that showed another and now shows this, or none yet. */
  found: 'same' | 'tab' | 'none';
  /** Whether the page was loaded, within a while. */
  loaded: () => Promise<boolean>;
  close: () => Promise<void>;
}

/** Serve a page, in a DTsanity tab that is still open where there is one. */
export async function openLine({ page, run, post }: Served): Promise<Line> {
  const before = keptLine();
  let me: Kept = before ?? { port: 0, key: randomBytes(16).toString('hex'), secret: randomBytes(32).toString('hex') };

  let seen: (which: 'same' | 'tab') => void;
  const answered = new Promise<'same' | 'tab'>((resolve) => (seen = resolve));
  let arrived: () => void;
  const load = new Promise<void>((resolve) => (arrived = resolve));
  // One tab takes the comparison over, though several may be open; none does once a new one is opened.
  let taking = !!before;
  let taker: string | undefined;

  const server = createServer((req, res) => void handle(req, res).catch(() => reply(res, 400)));
  const reply = (res: ServerResponse, status: number, body = '{}', type = 'application/json') => {
    if (res.headersSent) return;
    res.writeHead(status, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', connection: 'close' });
    res.end(body);
  };
  async function handle(req: IncomingMessage, res: ServerResponse) {
    const host = `127.0.0.1:${(server.address() as AddressInfo).port}`;
    // By its number only: a name made to point here (DNS rebinding) is turned away.
    if (req.headers.host !== host) return reply(res, 403);
    const url = new URL(req.url ?? '/', `http://${host}`);
    if (req.method === 'GET' && url.pathname === '/hello') {
      const nonce = url.searchParams.get('n') ?? '';
      return /^[0-9a-f]{32}$/.test(nonce) ? reply(res, 200, JSON.stringify({ proof: proofOf(me.secret, nonce) })) : reply(res, 400);
    }
    const [, key = '', what = ''] = url.pathname.split('/');
    const [a, b] = [Buffer.from(key), Buffer.from(me.key)];
    if (a.length !== b.length || !timingSafeEqual(a, b)) return reply(res, 404);
    if (req.method === 'GET' && what === '') {
      res.once('close', () => res.writableFinished && arrived());
      return reply(res, 200, page({ run, secret: me.secret }), 'text/html');
    }
    if (req.method === 'GET' && what === 'waiting') {
      const tab = url.searchParams.get('tab') ?? '';
      if (url.searchParams.get('run') === run) {
        taker ??= tab;
        seen('same');
        return reply(res, 200, '{"here":true}');
      }
      if (!taking || url.searchParams.get('free') !== '1' || (taker !== undefined && taker !== tab)) return reply(res, 200);
      taker = tab;
      seen('tab');
      return reply(res, 200, '{"next":true}');
    }
    if (req.method !== 'POST' || !post) return reply(res, 404);
    if (req.headers.origin !== `http://${host}` || !req.headers['content-type']?.startsWith('application/json')) return reply(res, 403);
    const parts: Buffer[] = [];
    let size = 0;
    for await (const part of req) {
      size += (part as Buffer).length;
      if (size > MAX_BYTES) return reply(res, 413);
      parts.push(part as Buffer);
    }
    const status = post(what, JSON.parse(Buffer.concat(parts).toString('utf8')), new Promise<void>((resolve) => res.once('finish', resolve)));
    return reply(res, status);
  }

  const listen = (port: number) =>
    new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, '127.0.0.1', () => (server.off('error', reject), resolve()));
    });
  let own = true;
  await listen(me.port).catch(async () => {
    // Another comparison of ours is open there, and keeps its line; anything else that has the port ends it.
    const nonce = randomBytes(16).toString('hex');
    own = !(await fetch(`http://127.0.0.1:${me.port}/hello?n=${nonce}`, { signal: AbortSignal.timeout(1000) }).then(async (r) => ((await r.json()) as { proof?: string }).proof === proofOf(me.secret, nonce), () => false));
    me = { port: 0, key: randomBytes(16).toString('hex'), secret: randomBytes(32).toString('hex') };
    taking = false;
    await listen(0);
  });
  me.port = (server.address() as AddressInfo).port;
  if (own) keep(me);

  let found: Line['found'] = 'none';
  if (taking && (await within(STILL_OPEN_MS, answered))) found = await answered;
  // It said it would, and didn't.
  if (found === 'tab' && !(await within(STILL_OPEN_MS, load))) found = 'none';
  taking = false;
  return {
    address: `http://127.0.0.1:${me.port}/${me.key}/`,
    found,
    loaded: () => within(LOAD_MS, load),
    close: async () => {
      server.close();
      await new Promise((resolve) => setTimeout(resolve, 200));
      server.closeAllConnections?.();
    },
  };
}

/** Bring the browser forward when a tab in it shows something new: on a Mac, where opening an app doesn't open a tab. */
export function showBrowser() {
  if (process.platform !== 'darwin') return;
  const script = 'ObjC.import("AppKit"); const w = $.NSWorkspace.sharedWorkspace; w.openURL(w.URLForApplicationToOpenURL($.NSURL.URLWithString("http://127.0.0.1")))';
  const child = spawn('osascript', ['-l', 'JavaScript', '-e', script], { detached: true, stdio: 'ignore' });
  child.on('error', () => {});
  child.unref();
}
