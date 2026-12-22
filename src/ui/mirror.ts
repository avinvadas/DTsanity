/**
 * Two versions of one view that overlap exactly, for the compare line.
 *
 * The original isn't laid out on its own: values decide too much of a layout
 * (which rows and sections there are, where a step's column falls, how wide a
 * column is). It is the live view's own structure, cloned, in which only the
 * parts that show a value are swapped for the same parts drawn from the
 * original files. Those parts are the slots: elements the views name with
 * `data-slot`. Everything outside a slot is the same on both sides by
 * construction; inside one, `align` gives both sides one size, and one height
 * to each line named the same on both (`data-line`).
 *
 * So a view that shows something new that follows from a token's value has
 * one thing to do: name its element with `data-slot`.
 */

const SLOT = '[data-slot]';
/** Grids whose lines are shared by many cells: their tracks are what is aligned, not each cell. */
const GRID = '.sys-grid, .unit-row, .loose-single .unit';
/** Slots inside another slot come and go with it. */
const outer = (root: ParentNode, selector: string) => [...root.querySelectorAll<HTMLElement>(selector)].filter((el) => !el.parentElement?.closest(SLOT));

/**
 * Turns `source` (the view drawn from the original files) into the live view's
 * structure with the source's values in it. A slot the original has nothing
 * for keeps its place, empty.
 */
export function mirror(live: HTMLElement, source: HTMLElement): HTMLElement {
  // In order under each name, as a name can come twice.
  const values = new Map<string, HTMLElement[]>();
  for (const el of outer(source, SLOT)) values.set(el.dataset.slot!, [...(values.get(el.dataset.slot!) ?? []), el]);
  // Into a plain element: a copied view must not start up as one.
  const clone = document.createElement('div');
  for (const child of live.childNodes) clone.append(child.cloneNode(true));
  const menus = live.querySelectorAll('select');
  clone.querySelectorAll('select').forEach((menu, i) => (menu.selectedIndex = menus[i]!.selectedIndex));
  for (const el of outer(clone, SLOT)) {
    const value = values.get(el.dataset.slot!)?.shift();
    if (!value) {
      el.classList.add('cmp-none');
      continue;
    }
    // Its place in a grid is the live one's.
    value.style.gridRow = el.style.gridRow;
    value.style.gridColumn = el.style.gridColumn;
    el.replaceWith(value);
  }
  source.replaceChildren(...clone.childNodes);
  // The live view keeps the ids: links and labels lead to it. Its menus open from there too.
  for (const el of source.querySelectorAll('[popover]')) el.remove();
  for (const el of source.querySelectorAll('[id]')) el.removeAttribute('id');
  return source;
}

const px = (n: number) => `${n}px`;
const tracks = (list: string) => list.split(' ').map(parseFloat);

/**
 * Gives both sides one set of sizes: the live view's widths, and for each row
 * or line the height of the taller side. Returns what gives the live view its
 * own heights back.
 */
export function align(live: HTMLElement, copy: HTMLElement): () => void {
  const pairs = (selector: string) => {
    const b = outer(copy, selector);
    return outer(live, selector).flatMap((a, i) => (b[i] ? [[a, b[i]] as const] : []));
  };
  const raised: (() => void)[] = [];
  /** Whichever of the two is shorter takes the other's height, borders and padding included. */
  const level = (list: { a: HTMLElement; b: HTMLElement; by: 'height' | 'minHeight' }[]) => {
    const heights = list.map(({ a, b }) => [a.getBoundingClientRect().height, b.getBoundingClientRect().height] as const);
    list.forEach(({ a, b, by }, i) => {
      const [was, is] = heights[i]!;
      if (was === is) return;
      const el = was > is ? b : a;
      const before = [el.style[by], el.style.boxSizing] as const;
      el.style[by] = px(Math.max(was, is));
      el.style.boxSizing = 'border-box';
      if (el === a) raised.push(() => ([a.style[by], a.style.boxSizing] = before));
    });
  };
  const own = (selector: string) => pairs(selector).filter(([a]) => a.tagName !== 'TD' && !a.parentElement!.closest(GRID) && !a.matches(GRID));

  // Widths first, all read before any is set: the live view's, on the copy.
  const tables = pairs('table').map(([a, b]) => ({ b, width: a.getBoundingClientRect().width, heads: [...a.querySelectorAll('thead th')].map((th) => th.getBoundingClientRect().width) }));
  const grids = pairs(GRID).map(([a, b]) => ({ a, b, width: a.getBoundingClientRect().width, columns: getComputedStyle(a).gridTemplateColumns }));
  const parts = own(SLOT).map(([a, b]) => ({ a, b, width: a.getBoundingClientRect().width }));
  for (const { b, width, heads } of tables) {
    b.style.cssText += `;table-layout:fixed;width:${px(width)};min-width:0;max-width:none`;
    b.querySelectorAll<HTMLElement>('thead th').forEach((th, i) => (th.style.cssText += `;box-sizing:border-box;min-width:0;width:${px(heads[i] ?? 0)}`));
  }
  for (const { b, width, columns } of grids) {
    b.style.gridTemplateRows = '';
    b.style.gridTemplateColumns = columns;
    b.style.width = px(width);
  }
  for (const { b, width } of parts) b.style.cssText += `;box-sizing:border-box;flex:none;max-width:none;width:${px(width)}`;
  const rows = pairs('tr');
  for (const [, b] of rows) b.style.height = '';
  for (const { b } of parts) b.style.minHeight = '';

  // Then heights, at those widths. The lines within a slot first, as the slot's own height follows from them.
  const within = pairs(SLOT).flatMap(([a, b]) => {
    const theirs = new Map([...b.querySelectorAll<HTMLElement>('[data-line]')].map((el) => [el.dataset.line!, el]));
    return [...a.querySelectorAll<HTMLElement>('[data-line]')].flatMap((el) => {
      const other = theirs.get(el.dataset.line!);
      if (other) other.style.minHeight = '';
      return other ? [{ a: el, b: other, by: 'minHeight' as const }] : [];
    });
  });
  level(within);
  level([...rows.map(([a, b]) => ({ a, b, by: 'height' as const })), ...parts.map(({ a, b }) => ({ a, b, by: 'minHeight' as const }))]);
  const lines = grids.map(({ a, b }) => ({ a, b, was: tracks(getComputedStyle(a).gridTemplateRows), is: tracks(getComputedStyle(b).gridTemplateRows) }));
  for (const { a, b, was, is } of lines) {
    if (was.length !== is.length || was.some(Number.isNaN)) continue;
    const both = was.map((h, i) => px(Math.max(h, is[i]!))).join(' ');
    // On both, even where nothing differs: a track given a size is rounded otherwise than one sized by its content.
    a.style.gridTemplateRows = b.style.gridTemplateRows = both;
    raised.push(() => (a.style.gridTemplateRows = ''));
  }
  return () => raised.forEach((give) => give());
}
