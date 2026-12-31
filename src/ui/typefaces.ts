import { ALWAYS, closestWeight, FONT_HOST, fontUrl, inLibrary, resolveStack, sampleStack } from '../fonts/resolve';
import type { Model } from '../model/types';
import { componentFamilies, cssFamilies, textFamilies } from '../semantic/typography';
import { store } from '../state/app';
import { repaintText } from './canvas';
import { h, masked } from './dom';
import { TIP } from './tips';

/**
 * The typefaces of the typography samples. One the browser has is simply
 * used. One it doesn't have can come from an online library, but only after
 * the person clicks: the library then sees the typeface's name. Names it
 * doesn't list are never sent. The strict build and the page `compare` opens
 * make no requests, so they use what the browser has, and the fallbacks.
 */

const KEY = 'dtsanity:online-typefaces';
const ONLINE = !__STRICT__;
const allowed = () => {
  try {
    return ONLINE && localStorage.getItem(KEY) === 'on';
  } catch {
    return false;
  }
};

/** Whether the browser has a family, measured once, before any is loaded: its letters differ from a plain fallback's. */
const has = new Map<string, boolean>();
let pen: CanvasRenderingContext2D | null | undefined;
function installed(family: string): boolean {
  const key = family.toLowerCase();
  const known = has.get(key);
  if (known !== undefined) return known;
  pen ??= document.createElement('canvas').getContext('2d');
  const width = (font: string) => ((pen!.font = `72px ${font}`), pen!.measureText('mmMWwilO0@&g Rag quartz').width);
  const name = `"${family.replace(/["\\]/g, '')}"`;
  // The page's own typeface travels with it.
  const ours = [...document.fonts].some((f) => f.family.replace(/^["']|["']$/g, '').toLowerCase() === key);
  const found = ours || (!!pen && ['monospace', 'serif', 'sans-serif'].some((g) => width(`${name}, ${g}`) !== width(g)));
  has.set(key, found);
  return found;
}

type Load = { state: 'loading' | 'ready' | 'failed'; face?: FontFace; arrives?: Promise<unknown> };
/** Weights asked for, by address. */
const loads = new Map<string, Load>();

/** Loads what the styles need from the library; `done` runs when the last of them, those already on their way included, has come or failed. */
function load(needs: readonly { family: string; weight: number }[], done?: () => void) {
  const waits: Promise<unknown>[] = [];
  for (const { family, weight } of needs) {
    const entry = inLibrary(family)!;
    const w = closestWeight(entry.weights, weight);
    const url = fontUrl(entry.name, w);
    const known = loads.get(url);
    if (known) {
      if (done && known.state === 'loading') waits.push(known.arrives!);
      continue;
    }
    const face = new FontFace(entry.name, `url(${url})`, { weight: String(w) });
    const one: Load = { state: 'loading', face };
    loads.set(url, one);
    one.arrives = face.load().then(
      () => {
        one.state = 'ready';
        // Stopped while it was on its way: it stays out.
        if (loads.get(url) === one) document.fonts.add(face);
      },
      () => (one.state = 'failed'),
    );
    waits.push(one.arrives);
  }
  if (waits.length) void Promise.all(waits).then(() => (done?.(), repaintText()));
}

function setAllowed(on: boolean) {
  try {
    if (on) localStorage.setItem(KEY, 'on');
    else localStorage.removeItem(KEY);
  } catch {
    // Private windows may keep nothing: the choice then holds for no longer than the page.
  }
  if (on) return;
  for (const { face } of loads.values()) if (face) document.fonts.delete(face);
  loads.clear();
  repaintText();
}

/** The weight of the “Aa” on a color pair. */
export const PAIR_WEIGHT = 600;
const stacks = new WeakMap<Model, Map<string, string[]>>();

/**
 * The typeface of samples that show no style of their own: the set's text
 * typeface, by the same rules as the typography samples, so every view shows
 * the same one. A component's color (`fg`) is shown in the typeface that
 * component gives it, when its tokens say. The page's own when the set names none.
 */
export function sampleFamily(fg = '', theme = 0): string {
  const s = store.get();
  const model = s.themeModels[theme]?.model ?? s.model;
  const known = stacks.get(model) ?? new Map<string, string[]>();
  stacks.set(model, known);
  let stack = known.get(fg);
  if (!stack) known.set(fg, (stack = sampleStack((fg && componentFamilies(model, fg)) || textFamilies(model) || [])));
  if (!stack.length) return "'Sofia Sans', system-ui, sans-serif";
  const online = allowed() ? resolveStack(stack, installed)?.online : undefined;
  if (online) load([{ family: online, weight: PAIR_WEIGHT }]);
  return cssFamilies(stack);
}

const list = (names: readonly string[]) => names.map((n, i) => [i ? (i === names.length - 1 ? ' and ' : ', ') : '', masked(h('strong', null, n))]);

/** The line above the samples that says which typefaces they aren't shown in, and why. Null when all are as the tokens ask. */
export function typefaceNote(styles: readonly { families: readonly string[]; weight: string | undefined }[], redraw: () => void): HTMLElement | null {
  const use = allowed();
  const online = new Map<string, { family: string; weight: number }[]>();
  const missing = new Map<string, string>();
  for (const { families, weight } of styles) {
    const r = resolveStack(families, installed);
    if (!r) continue;
    const w = weight === 'bold' ? 700 : Number(weight) || 400;
    if (r.online && ONLINE) online.set(r.online, [...(online.get(r.online) ?? []), { family: r.online, weight: w }]);
    // What the tokens ask for first, unless it is shown or can be.
    if (r.shown !== r.wanted && !(ONLINE && r.online === r.wanted)) missing.set(r.wanted, (ONLINE && use && r.online) || r.shown || 'the browser’s own');
  }
  if (use) load([...online.values()].flat(), redraw);
  const state = (family: string) => {
    const entry = inLibrary(family)!;
    const all = online.get(family)!.map((n) => loads.get(fontUrl(entry.name, closestWeight(entry.weights, n.weight)))?.state);
    return all.includes('loading') ? 'loading' : all.includes('ready') ? 'ready' : 'failed';
  };
  const names = [...online.keys()];
  const failed = use ? names.filter((n) => state(n) === 'failed') : [];
  const fine = names.filter((n) => !failed.includes(n));
  const generic = (n: string) => (ALWAYS.has(n.toLowerCase()) ? `the system’s ${n}` : n);
  const lines = [
    fine.length && !use
      ? h('span', null, list(fine), fine.length === 1 ? ' isn’t available in this browser, so its fallback is shown. ' : ' aren’t available in this browser, so their fallbacks are shown. ', h('button', { type: 'button', class: 'small', 'data-tip': TIP.typefaceLoad, onclick: () => (setAllowed(true), sampleFamily(), redraw()) }, fine.length === 1 ? 'Load it online' : 'Load them online'))
      : null,
    fine.length && use
      ? h('span', null, list(fine), fine.some((n) => state(n) === 'loading') ? ' loading from ' : ' shown from ', new URL(FONT_HOST).host, '. ', h('button', { type: 'button', class: 'small', 'data-tip': TIP.typefaceStop, onclick: () => (setAllowed(false), redraw()) }, 'Stop loading online'))
      : null,
    failed.length ? h('span', null, list(failed), ' couldn’t be loaded, so the fallback is shown.') : null,
    missing.size ? h('span', null, [...missing].map(([n, f], i) => [i ? ', ' : '', masked(h('strong', null, n)), ' shown in ', masked(h('span', null, generic(f)))]), `: not available in this browser${ONLINE ? ' or online' : ''}.`) : null,
  ].filter((x) => x !== null);
  return lines.length ? h('p', { class: 'meta typeface-note', role: 'status' }, lines) : null;
}
