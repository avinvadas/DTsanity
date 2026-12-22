import { h } from './dom';
import { TIP } from './tips';

/**
 * The tokens column of the pairs tables, as wide as its names until its right
 * edge is dragged. One width for every table, kept while the page is open. It
 * never takes more than its share of the table, so the samples stay in view;
 * names that don't fit lose their beginning (see `.role-name`).
 */

/** The most of a table's width the column may take. */
export const MOST = 0.66;
const LEAST = 128;
const STEP = 16;
/** How near the edge a press has to be to take hold of it. */
const REACH = 8;

/** The width picked by dragging; none until then. */
let picked: number | undefined;
/** Each table's column at the width of its names. */
const natural = new WeakMap<HTMLElement, number>();

/** The column's width in a table with `room` px: as picked, else as its names need, within its limits. */
export function columnWidth(room: number, names: number, wanted?: number): number {
  const most = Math.floor(room * MOST);
  return Math.min(most, wanted === undefined ? Math.ceil(names) : Math.max(LEAST, Math.round(wanted)));
}

const WRAP = '.roles-wrap';
const headOf = (wrap: HTMLElement) => wrap.querySelector<HTMLElement>('.roles-head')!;

/** The width a table can take where it stands, inside its frame. */
function roomOf(wrap: HTMLElement): number {
  const host = (wrap.closest('.pairs-block') ?? wrap).parentElement!;
  const s = getComputedStyle(host);
  return host.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight) - (wrap.offsetWidth - wrap.clientWidth);
}

/** Size the column of every table on show in `root`. */
export function fitRoles(root: HTMLElement) {
  const wraps = [...root.querySelectorAll<HTMLElement>(WRAP)].filter((w) => w.offsetWidth);
  // All read before any is written: a new table is measured before it is given a width.
  const sizes = wraps.map((wrap) => {
    if (!natural.has(wrap)) natural.set(wrap, headOf(wrap).getBoundingClientRect().width);
    const room = roomOf(wrap);
    return { wrap, room, width: columnWidth(room, natural.get(wrap)!, picked) };
  });
  for (const { wrap, room, width } of sizes) {
    wrap.style.setProperty('--roles-w', `${width}px`);
    const edge = wrap.querySelector<HTMLElement>('.roles-edge')!;
    const most = Math.floor(room * MOST);
    edge.setAttribute('aria-valuemin', String(Math.min(LEAST, most)));
    edge.setAttribute('aria-valuemax', String(most));
    edge.setAttribute('aria-valuenow', String(width));
    edge.setAttribute('aria-valuetext', `${width} pixels`);
  }
}

/** The column's edge, in its header: a separator for the keyboard and screen readers. */
export const rolesEdge = () =>
  h('span', { class: 'roles-edge', role: 'separator', tabindex: '0', 'aria-orientation': 'vertical', 'aria-label': 'Width of the tokens column', 'data-tip': TIP.rolesEdge });

/** Drag the column's edge, anywhere along it, in any table of `root`. A double click gives the names their own width again. */
export function resizeRoles(root: HTMLElement) {
  const set = (width: number | undefined) => {
    picked = width;
    fitRoles(root);
    // The comparison lies over the table, and follows its columns.
    root.dispatchEvent(new CustomEvent('columnresize', { bubbles: true }));
  };
  /** The table whose column edge is under the pointer. */
  const grabbed = (e: MouseEvent) => {
    const cell = (e.target as HTMLElement).closest<HTMLElement>('.roles-head, .roles-cell');
    return cell && Math.abs(cell.getBoundingClientRect().right - e.clientX) <= REACH ? cell.closest<HTMLElement>(WRAP) : null;
  };
  root.addEventListener('pointerdown', (e) => {
    const wrap = e.button ? null : grabbed(e);
    if (!wrap) return;
    e.preventDefault();
    const from = headOf(wrap).getBoundingClientRect().width;
    wrap.setPointerCapture(e.pointerId);
    wrap.classList.add('resizing');
    const move = (ev: PointerEvent) => {
      // A click that doesn't move leaves the width as it is.
      if (ev.clientX !== e.clientX || picked !== undefined) set(Math.min(from + ev.clientX - e.clientX, roomOf(wrap) * MOST));
    };
    const end = () => {
      wrap.classList.remove('resizing');
      wrap.removeEventListener('pointermove', move);
      wrap.removeEventListener('lostpointercapture', end);
    };
    wrap.addEventListener('pointermove', move);
    wrap.addEventListener('lostpointercapture', end);
  });
  root.addEventListener('dblclick', (e) => grabbed(e) && set(undefined));
  root.addEventListener('keydown', (e) => {
    const edge = (e.target as HTMLElement).closest<HTMLElement>('.roles-edge');
    if (!edge) return;
    const now = Number(edge.getAttribute('aria-valuenow'));
    const most = Number(edge.getAttribute('aria-valuemax'));
    if (e.key === 'ArrowLeft') set(now - STEP);
    else if (e.key === 'ArrowRight') set(Math.min(most, now + STEP));
    else if (e.key === 'Home') set(LEAST);
    else if (e.key === 'End') set(most);
    else return;
    e.preventDefault();
  });
}
