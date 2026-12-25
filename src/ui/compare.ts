import { reading, store } from '../state/app';
import { changedOf, onlyChanges, type Changed, type ViewChanges } from '../state/changed';
import { compare, hasChanges, originalState } from '../state/compare';
import { changeLines, changesUnseen } from './compare-phone';
import { h, icon, masked, plural } from './dom';
import { align, mirror } from './mirror';
import { TIP } from './tips';

/**
 * Before and after, inside the views themselves. One line, resting on the
 * sidebar's edge, is pulled across the data area: left of it the view as the
 * files were loaded, right of it the view now. The line stays where it is
 * from one view to the next, so a whole set can be looked over at one split.
 *
 * The original is the live view's own structure with the original files' values
 * in it (see mirror.ts), so both sides always overlap; it is laid over the live
 * one and cut at the line. It is only to
 * look at: it takes no clicks and no focus, and assistive technology is given
 * a list of what changed instead.
 *
 * The line is a slider for the keyboard and screen readers. The same three
 * choices are buttons in the row beneath the view's title, for anyone who
 * can't or won't drag; without a sidebar (820px and under) those are all there is.
 */

/** The views where colors are what is looked at. The rest list findings, which come and go as things are fixed. */
const VIEWS = ['components', 'semantic', 'colors', 'tokens'];
const STEP = 2;
const PAGE = 10;
/** How long the live view has to hold still before the original is drawn again. */
const SETTLE_MS = 150;

type Copyable = HTMLElement & { copy(): HTMLElement; changeCount(c: Changed): ViewChanges };

export function installCompare() {
  const workspace = document.querySelector<HTMLElement>('main.workspace');
  if (!workspace) return undefined;
  const wide = matchMedia('(min-width: 821px)');
  const phone = matchMedia('(max-width: 640px)');
  /** How much of the width shows the original, from the left, 0–100. */
  let split = 0;
  let view: HTMLElement | undefined;
  /** The view the original is drawn for; none while the line rests. */
  let drawn: HTMLElement | undefined;
  /** What can be scrolled sideways, by class, as it is met: both sides move together. */
  const scrollers = new Set<string>();

  const slot = h('div', { class: 'view' });
  const original = masked(h('div', { class: 'cmp-original', 'aria-hidden': 'true', hidden: true }, h('div', { inert: true }, slot)));
  const handle = h('div', { class: 'cmp-handle', role: 'slider', tabindex: '0', 'aria-label': 'Compare original and fixed', 'aria-orientation': 'horizontal', 'aria-valuemin': '0', 'aria-valuemax': '100', 'data-tip': TIP.compare });
  /** What the line is for, in words, beside its handle in the sidebar: opens the comparison halfway, and closes it from anywhere. */
  const toggleLabel = h('span', {}, 'Compare with original');
  const toggle = h('button', { type: 'button', class: 'nav-item cmp-toggle', hidden: true, onclick: () => setSplit(split ? 0 : 50) }, icon('compare'), icon('compare-off'), toggleLabel);
  const line = h('div', { class: 'cmp-line', hidden: true }, h('span', { class: 'cmp-side cmp-side-before', 'aria-hidden': 'true' }, 'Original'), h('span', { class: 'cmp-side cmp-side-after', 'aria-hidden': 'true' }, 'Fixed'), handle);
  const buttons = ([['Original', 100], ['Split', 50], ['Fixed', 0]] as const).map(([label, at]) => h('button', { type: 'button', 'data-at': String(at), onclick: () => setSplit(at) }, label));
  const list = h('div');
  const choices = h('div', { class: 'segmented', role: 'group', 'aria-label': 'Compare with the original', 'data-tip': TIP.compare }, buttons);
  /** Leaves out of every compared view what comes out the same. It stays on from one view to the next, line or no line. */
  const only = h('input', { type: 'checkbox', onchange: () => onlyChanges.set({ on: only.checked }) });
  const onlyText = h('span');
  const onlyLabel = h('label', { class: 'cmp-field cmp-check cmp-only', 'data-tip': TIP.onlyChanges, hidden: true }, only, onlyText);
  /** In its place where the view has no change to show. */
  const none = h('span', { class: 'cmp-field cmp-none-here', hidden: true });
  const spoken = h('div', { class: 'visually-hidden' });
  const bar = masked(h('div', { class: 'cmp-switch', hidden: true }, list, onlyLabel, none, choices, spoken));
  workspace.append(original, bar);
  // Right after the sidebar in reading order, as it is on screen.
  const sidebar = document.querySelector<HTMLElement>('.sidebar');
  sidebar?.after(line);
  // Last in the sidebar for now: the appearance switch is added after it.
  sidebar?.append(toggle);

  /** The handle, level with its button in the sidebar. Where a short window has that button out of sight, it stays in the window. */
  const level = () => {
    if (line.hidden) return;
    const at = toggle.getBoundingClientRect();
    if (!at.height) return;
    const half = handle.offsetHeight / 2;
    const y = Math.min(at.top + at.height / 2, innerHeight - half - 8);
    line.style.setProperty('--cmp-y', `${Math.max(y, half + 8)}px`);
  };

  /** How much of this view changed: with the choice to see only that, or, where nothing did, said alone. */
  const tally = () => {
    const live = view?.querySelector<Copyable>('tt-semantic, tt-palettes, tt-tokens');
    if (!live) return;
    const all = changedOf(store.get());
    const { n, total, what, theme } = live.changeCount(all);
    const count = `${n} of ${what === 'pair and style' ? `${total} pairs and styles` : plural(total, what)}`;
    const where = theme ? ` in ${theme}` : '';
    onlyLabel.hidden = !n;
    only.checked = onlyChanges.get().on;
    none.hidden = !!n;
    onlyText.replaceChildren('Show changes only', h('span', { class: 'cmp-count' }, ` (${count}${where})`));
    const elsewhere = all.tokens.size - all.gone.length;
    if (all.tokens.size) none.removeAttribute('data-tip');
    else none.dataset.tip = TIP.nothingDifferent;
    const link = elsewhere && !(view!.dataset.view === 'tokens' && !theme) ? h('a', { href: '#tokens' }, elsewhere === 1 ? 'See the changed token' : `See the ${elsewhere} changed tokens`) : undefined;
    none.replaceChildren(
      ...(!all.tokens.size
        ? ['Nothing looks different, only written differently']
        : [h('span', { class: link ? 'cmp-count' : undefined }, total ? `${count} changed${where}` : `No ${what}s here`), ...(link ? [link] : [])]),
    );
  };

  const draw = () => {
    if (!view || !split) return;
    const live = view.querySelector<Copyable>('tt-semantic, tt-palettes, tt-tokens');
    if (!live) return;
    const s = store.get();
    settleRows();
    const copy = mirror(live, reading(originalState(s), () => live.copy()));
    slot.replaceChildren(copy);
    drawn = view;
    settleRows = align(live, copy);
    for (const cls of scrollers) followSideways(cls);
    const open = list.querySelector('details')?.open ?? false;
    const c = compare(s);
    const unseen = changesUnseen(c) as HTMLDetailsElement | null;
    if (unseen) unseen.open = open;
    list.replaceChildren(unseen ?? '');
    spoken.replaceChildren(changeLines(c) ?? '');
  };

  /** Give the live view's rows their own heights back. */
  let settleRows = () => {};
  /** The view got wider or narrower, and its layout changed with it. */
  const fit = () => {
    const live = view?.querySelector<HTMLElement>('tt-semantic, tt-palettes, tt-tokens');
    const copy = slot.firstElementChild as HTMLElement | null;
    if (!split || !live || !copy || drawn !== view) return;
    settleRows();
    settleRows = align(live, copy);
  };

  const place = () => {
    if (!view) return;
    level();
    const w = workspace.getBoundingClientRect();
    const x = (w.width * split) / 100;
    if (split) {
      // The longer of the two sets the height, so neither is cut short.
      const height = `${slot.offsetHeight}px`;
      if (view.style.minHeight !== height) view.style.minHeight = height;
      original.style.height = `${view.offsetTop + view.offsetHeight}px`;
      original.style.clipPath = `inset(0 ${w.width - x}px 0 0)`;
    } else view.style.minHeight = '';
    line.style.left = `${w.left + x}px`;
    const row = view.querySelector<HTMLElement>('.vh-summary')?.getBoundingClientRect();
    if (row) {
      // Beside the sidebar the header it is in stays at the window's top, and so does this.
      const from = wide.matches ? { top: 0, right: document.documentElement.clientWidth } : w;
      bar.style.top = `${row.top - from.top + (row.height - bar.offsetHeight) / 2}px`;
      bar.style.right = `${from.right - row.right}px`;
      workspace.style.setProperty('--cmp-w', `${bar.offsetWidth + 8}px`);
    }
  };

  function setSplit(v: number) {
    split = Math.round(Math.min(100, Math.max(0, v)) * 10) / 10;
    const shown = Math.round(split);
    handle.setAttribute('aria-valuenow', String(shown));
    handle.setAttribute('aria-valuetext', split === 100 ? 'All original' : split === 0 ? 'All fixed' : `Original on the left, fixed on the right, line at ${shown}%`);
    for (const b of buttons) {
      const on = b.dataset.at === (split === 100 ? '100' : split === 0 ? '0' : '50');
      b.classList.toggle('on', on);
      b.setAttribute('aria-pressed', String(on));
    }
    toggle.classList.toggle('open', split > 0);
    toggleLabel.textContent = split ? 'Collapse compare view' : 'Compare with original';
    line.classList.toggle('at-start', split === 0);
    line.classList.toggle('at-end', split === 100);
    original.hidden = split === 0;
    if (split && drawn !== view) draw();
    if (!split) {
      // Back on the sidebar: nothing is kept drawn for it.
      settleRows();
      slot.replaceChildren();
      list.replaceChildren();
      spoken.replaceChildren();
      drawn = undefined;
    }
    place();
  }

  /** Show, hide and place everything for the view on screen. */
  const sync = () => {
    const now = [...workspace.querySelectorAll<HTMLElement>(':scope > .view[data-view]')].find((v) => !v.hidden);
    const on = !phone.matches && !!now && VIEWS.includes(now.dataset.view!) && hasChanges(store.get());
    const next = on ? now : undefined;
    if (view && view !== next) view.style.minHeight = '';
    view = next;
    workspace.classList.toggle('can-compare', on);
    const { baseline } = store.get();
    for (const el of [handle, choices]) el.dataset.tip = baseline ? TIP.compareWith(baseline.label) : TIP.compare;
    line.hidden = bar.hidden = toggle.hidden = !on;
    if (!on) {
      settleRows();
      original.hidden = true;
      slot.replaceChildren();
      drawn = undefined;
      // Undone back to the original: there is no line left to come back to.
      if (!hasChanges(store.get())) {
        split = 0;
        only.checked = false;
        if (onlyChanges.get().on) onlyChanges.set({ on: false });
      }
      return;
    }
    // No sidebar, no line: all of one or all of the other.
    if (!wide.matches && split > 0 && split < 100) split = 100;
    tally();
    setSplit(split);
  };

  let timer: number | undefined;
  /** The live view redrew, or something in it opened or closed: the original follows once it holds still. */
  const settle = () => {
    clearTimeout(timer);
    timer = window.setTimeout(() => {
      if (view) tally();
      if (split && view) draw();
      place();
    }, SETTLE_MS);
  };
  new MutationObserver((records) => {
    const theirs = records.filter((r) => !original.contains(r.target) && !bar.contains(r.target));
    if (!theirs.length) return;
    if (theirs.some((r) => r.attributeName === 'hidden' && r.target.parentNode === workspace)) sync();
    settle();
  }).observe(workspace, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden', 'open'] });
  store.subscribe((s, prev) => {
    if (s.files !== prev.files) sync();
    settle();
  });
  wide.addEventListener('change', sync);
  phone.addEventListener('change', sync);
  let width = 0;
  const size = new ResizeObserver(() => {
    if (workspace.clientWidth !== width) {
      width = workspace.clientWidth;
      fit();
    }
    place();
  });
  // A window shorter than the page's least height scrolls the sidebar too.
  addEventListener('scroll', level, { passive: true });
  sidebar?.addEventListener('scroll', level, { passive: true });
  addEventListener('resize', level);
  // A column's edge was dragged in the live view: the original keeps to it.
  let fitting = 0;
  workspace.addEventListener('columnresize', () => {
    cancelAnimationFrame(fitting);
    fitting = requestAnimationFrame(() => (fit(), place()));
  });
  for (const el of [workspace, slot, bar, ...(sidebar ? [sidebar, ...sidebar.children] : [])]) size.observe(el);

  handle.addEventListener('keydown', (e) => {
    const by: Record<string, number> = { ArrowLeft: -STEP, ArrowDown: -STEP, ArrowRight: STEP, ArrowUp: STEP, PageDown: -PAGE, PageUp: PAGE };
    if (e.key in by) setSplit(split + by[e.key]!);
    else if (e.key === 'Home' || e.key === 'Escape') setSplit(0);
    else if (e.key === 'End') setSplit(100);
    else return;
    e.preventDefault();
  });
  // Dragging the line, from its handle or anywhere along it.
  line.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    e.preventDefault();
    handle.focus({ preventScroll: true });
    line.setPointerCapture(e.pointerId);
    const resting = split === 0;
    const move = (ev: PointerEvent) => {
      const w = workspace.getBoundingClientRect();
      const x = ev.clientX - w.left;
      // Near either edge it settles on it.
      setSplit(x < 12 ? 0 : x > w.width - 12 ? 100 : (x / w.width) * 100);
    };
    const up = (ev: PointerEvent) => {
      // Where it was let go, which the last move may not have reached. A plain click opens it halfway from rest, and otherwise leaves it.
      if (ev.type === 'pointerup') {
        if (Math.abs(ev.clientX - e.clientX) > 2) move(ev);
        else if (resting) setSplit(50);
      }
      line.removeEventListener('pointermove', move);
      line.removeEventListener('pointerup', up);
      line.removeEventListener('pointercancel', up);
    };
    line.addEventListener('pointermove', move);
    line.addEventListener('pointerup', up);
    line.addEventListener('pointercancel', up);
  });

  // Keyboard focus reaching something under the original: the line steps back to show it.
  workspace.addEventListener('focusin', (e) => {
    const el = e.target as HTMLElement;
    if (!split || !view?.contains(el) || !el.matches(':focus-visible')) return;
    const w = workspace.getBoundingClientRect();
    const left = el.getBoundingClientRect().left - w.left;
    if (left < (w.width * split) / 100) setSplit(wide.matches ? ((left - 12) / w.width) * 100 : 0);
  });

  const peers = (root: ParentNode, cls: string) => [...root.querySelectorAll<HTMLElement>(`.${CSS.escape(cls)}`)];
  function followSideways(cls: string) {
    const theirs = peers(slot, cls);
    peers(view!, cls).forEach((el, i) => theirs[i] && (theirs[i].scrollLeft = el.scrollLeft));
  }
  workspace.addEventListener(
    'scroll',
    (e) => {
      const el = e.target as HTMLElement;
      const cls = el.classList?.[0];
      if (!cls || !view?.contains(el)) return;
      scrollers.add(cls);
      if (split) followSideways(cls);
    },
    true,
  );
  // Scrolling sideways over the original moves the live view beneath, and the original with it.
  original.addEventListener(
    'wheel',
    (e) => {
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      original.style.pointerEvents = 'none';
      let el = document.elementFromPoint(e.clientX, e.clientY);
      original.style.pointerEvents = '';
      while (el && el !== workspace && !(el.scrollWidth > el.clientWidth && /auto|scroll/.test(getComputedStyle(el).overflowX))) el = el.parentElement;
      if (!el || el === workspace) return;
      el.scrollLeft += e.deltaX;
      e.preventDefault();
    },
    { passive: false },
  );

  setSplit(0);
  sync();
  return {
    /** Open the comparison halfway, in the view on screen. */
    open() {
      split = 50;
      sync();
    },
  };
}
