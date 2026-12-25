import type { PageLine } from '../io/comparison';

/**
 * The page's end of the private line to the command that opened it (src/cli/line.ts), on this computer only. It says
 * the page is here, and when a later comparison is waiting to be seen, this tab shows it instead of a new one.
 */

/** How often it asks: the command waits a little longer than this before it opens a tab. */
const ASK_MS = 1500;

const hex = (x: ArrayBuffer | Uint8Array) => [...new Uint8Array(x)].map((b) => b.toString(16).padStart(2, '0')).join('');
const random = () => hex(crypto.getRandomValues(new Uint8Array(16)));

/** Every so often, also in a tab that isn't in front: browsers slow a hidden page's own timers down to one a minute, and not a worker's. */
function everySoOften(run: () => void) {
  const plainly = () => void window.setInterval(run, ASK_MS);
  try {
    const at = URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${ASK_MS})`], { type: 'text/javascript' }));
    const worker = new Worker(at);
    worker.onmessage = run;
    worker.onerror = plainly;
  } catch {
    plainly();
  }
}

export interface Ends {
  /** Nothing on the page would be lost if it showed another comparison. */
  free: () => boolean;
  /** Told each time whether the command that opened this page is there. */
  here?: (there: boolean) => void;
}

export function startLine({ run, secret }: PageLine, { free, here }: Ends) {
  const tab = random();
  let there = true;
  let asking = false;
  /** Whether it is DTsanity that answers: nothing private is said to anything else that may listen there by now. */
  const isOurs = async () => {
    const nonce = random();
    const { proof } = (await (await fetch(new URL(`/hello?n=${nonce}`, location.href))).json()) as { proof?: string };
    const bytes = new Uint8Array(secret.match(/../g)!.map((x) => parseInt(x, 16)));
    const key = await crypto.subtle.importKey('raw', bytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return proof === hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(nonce)));
  };
  const ask = async () => {
    if (asking) return;
    asking = true;
    try {
      if (!there && !(await isOurs())) return here?.(false);
      const r = await fetch(new URL(`waiting?run=${run}&tab=${tab}&free=${free() ? 1 : 0}`, location.href));
      const x = r.ok ? ((await r.json()) as { here?: boolean; next?: boolean }) : {};
      if (x.next) return location.reload();
      there = !!x.here;
      here?.(there);
    } catch {
      there = false;
      here?.(false);
    } finally {
      asking = false;
    }
  };
  everySoOften(() => void ask());
  void ask();
}
