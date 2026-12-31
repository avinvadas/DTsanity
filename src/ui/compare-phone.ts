import { simulate, VISIONS, type Vision } from '../color/cvd';
import { formatColor, paintStyle, type ColorInfo } from '../color/format';
import { ALL_THEMES, reading, store } from '../state/app';
import { changedIn, changeCounts, changes, compare, originalState, unreadBefore, type Comparison, type Side } from '../state/compare';
import { changedOf } from '../state/changed';
import { diagnose } from '../state/diagnose';
import { glyphOf, type Pair } from '../semantic/pairs';
import { h, icon, masked, plural } from './dom';
import { TIP } from './tips';
import { sampleFamily } from './typefaces';

/**
 * Phones: how the change looks, as a specimen painted with the tokens as they
 * were loaded or as they are now, one at a time. (Wider screens compare inside
 * each view: see compare.ts. Phones have no such views, and no width to split.)
 *
 * The specimen is built from the pairs DTsanity shows, nothing else: each
 * background a surface, and on it every foreground found with it (text,
 * icons, borders). It is not the product's interface, and says so. The colors
 * that changed are listed beside it as text.
 */

/** A token's name, short enough for a specimen: its last parts. */
function shortName(id: string): string {
  const parts = id.split('.');
  return parts.length > 3 ? `…${parts.slice(-3).join('.')}` : id;
}

const paint = (c: ColorInfo | undefined, vision: Vision) => (c ? paintStyle(simulate(c, vision), store.get().settings.gamut) : undefined);

/** One side of the specimen, for one theme and vision. Both sides are built the same way, so nothing moves when switching. */
function specimen(c: Comparison, side: Side, theme: number, vision: Vision, mark: boolean): HTMLElement {
  const groups = new Map<string, Pair[]>();
  for (const p of c.pairs) groups.set(p.bg, [...(groups.get(p.bg) ?? []), p]);
  const page = paint(side.page(theme), vision);
  return h(
    'div',
    { class: 'cmp-grid' },
    [...groups].map(([bg, pairs]) => {
      const surface = paint(side.color(bg, theme), vision);
      const bgChanged = mark && changedIn(c, bg, theme);
      return h(
        'figure',
        { class: 'cmp-tile' },
        h('figcaption', { class: 'cmp-cap' }, shortName(bg)),
        // The page beneath, so a translucent surface shows as it would.
        h(
          'div',
          { class: 'cmp-page', style: page ? `background:${page}` : undefined },
          h(
            'div',
            { class: `cmp-surface${surface ? '' : ' cmp-absent'}${bgChanged ? ' cmp-changed' : ''}`, style: surface ? `background:${surface}` : undefined },
            pairs.map((p) => item(c, side, p, theme, vision, mark)),
          ),
        ),
      );
    }),
  );
}

function item(c: Comparison, side: Side, p: Pair, theme: number, vision: Vision, mark: boolean): HTMLElement {
  const fg = paint(side.color(p.fg, theme), vision);
  const cls = `${fg ? '' : ' cmp-absent'}${mark && changedIn(c, p.fg, theme) ? ' cmp-changed' : ''}`;
  const name = shortName(p.fg);
  const glyph = glyphOf(p);
  if (glyph === 'border') return h('div', { class: `cmp-border${cls}`, style: fg ? `border-color:${fg};color:${fg}` : undefined }, name);
  if (glyph === 'ui') return h('div', { class: `cmp-ui${cls}`, style: fg ? `color:${fg}` : undefined }, h('span', { class: 'cmp-mark' }, icon('check')), name);
  return h('div', { class: `cmp-text${cls}`, style: fg ? `color:${fg}` : undefined }, h('span', { class: 'cmp-aa', style: `font-family:${sampleFamily(p.fg, theme)}` }, 'Aa'), h('span', null, name));
}

const hexOf = (x?: ColorInfo) => (x ? formatColor(x, 'hex').text : 'none');
const changeSwatch = (x?: ColorInfo) => h('span', { class: 'cmp-chip', style: x ? `background:${paintStyle(x, store.get().settings.gamut)}` : undefined, 'aria-hidden': 'true' });

/** Every change as text, before and after: for anyone who can't see the views, or has none (phones). */
export function changeLines(c: Comparison, keepTo: (id: string) => boolean = () => true): HTMLElement | null {
  const list = changes(c).filter((x) => keepTo(x.id));
  // The same change in several themes is one line, naming them.
  const lines = new Map<string, { id: string; before?: ColorInfo; after?: ColorInfo; themes: string[] }>();
  for (const x of list) {
    const key = `${x.id}|${hexOf(x.before)}|${hexOf(x.after)}`;
    const line = lines.get(key) ?? { id: x.id, before: x.before, after: x.after, themes: [] };
    line.themes.push(c.themes[x.theme]!);
    lines.set(key, line);
  }
  // What isn't a color, or holds one within it, as a shadow does.
  const colors = new Set(list.map((x) => x.id));
  const others = [...changedOf(store.get()).tokens].filter(([id]) => !colors.has(id) && keepTo(id));
  const where = (themes: string[]) => (c.themes.length < 2 ? null : h('span', { class: 'cmp-theme' }, themes.length === c.themes.length ? 'all themes' : themes.join(', ')));
  if (!lines.size && !others.length) return null;
  return h(
    'ul',
    null,
    [...lines.values()].map((x) =>
      h('li', null, h('code', null, x.id), where(x.themes), h('span', { class: 'cmp-values' }, changeSwatch(x.before), hexOf(x.before), ' → ', changeSwatch(x.after), hexOf(x.after))),
    ),
    others.map(([id, at]) => h('li', null, h('code', null, id), where([...at].map((t) => c.themes[t]!)))),
  );
}

/** Why the original has no color for some tokens, as the views say it of files they can't read. */
function unreadNote(unread: number): HTMLElement | null {
  if (!unread) return null;
  const cause = reading(originalState(store.get()), () => diagnose('semantic', 1).partial);
  return h('p', { class: 'cmp-unread' }, `The original has no color to show for ${plural(unread, 'token')}.${cause ? ` In the original, ${cause.text}` : ''}`);
}

/** The changes no view has a place for: tokens that are gone, and colors the original can't show. Nothing when there are none. */
export function changesUnseen(c: Comparison): HTMLElement | null {
  const gone = new Set(changedOf(store.get()).gone);
  const unread = unreadBefore(c);
  if (!gone.size && !unread) return null;
  return h(
    'details',
    { class: 'cmp-changes' },
    h('summary', null, [gone.size ? `${gone.size} removed` : '', unread ? `${unread} unreadable in the original` : ''].filter(Boolean).join(', ')),
    h('div', null, unreadNote(unread), gone.size ? changeLines(c, (id) => gone.has(id)) : null),
  );
}

/** Everything that changed, listed: the phone's only place for it. */
function changeList(c: Comparison): HTMLElement {
  const { different, oneSided } = changeCounts(changes(c));
  const unread = unreadBefore(c);
  const alone = oneSided - unread;
  return h(
    'details',
    { class: 'cmp-changes' },
    h('summary', null, `What changed: ${plural(different, 'color')}${alone > 0 ? `, ${alone} in one version only` : ''}${unread ? `, ${unread} unreadable in the original` : ''}`),
    unreadNote(unread),
    changeLines(c) ?? h('p', null, TIP.nothingDifferent),
  );
}

export function openCompare(): void {
  const s = store.get();
  const c = compare(s);
  const opener = document.activeElement as HTMLElement | null;
  let theme = Math.max(0, s.themeModels.findIndex((m) => m.theme.id === s.activeTheme && s.activeTheme !== ALL_THEMES));
  let vision: Vision = 'normal';
  let mark = false;
  let side: 'before' | 'after' = 'after';

  const stage = h('div', { class: 'cmp-stage', role: 'img' });
  const modes = ([['before', 'Original'], ['after', 'Fixed']] as const).map(([id, label]) =>
    h('button', { type: 'button', 'data-side': id, onclick: () => ((side = id), draw()) }, label),
  );
  const draw = () => {
    stage.replaceChildren(specimen(c, c[side], theme, vision, mark));
    stage.setAttribute('aria-label', `Specimen of your tokens, ${side === 'before' ? 'original' : 'fixed'}. The colors that changed are listed under What changed.`);
    for (const b of modes) {
      b.classList.toggle('on', b.dataset.side === side);
      b.setAttribute('aria-pressed', String(b.dataset.side === side));
    }
  };

  const select = (label: string, options: { value: string; text: string }[], value: string, change: (v: string) => void) =>
    h('label', { class: 'cmp-field' }, h('span', null, label), h('select', { onchange: (e: Event) => change((e.target as HTMLSelectElement).value) }, options.map((o) => h('option', { value: o.value, ...(o.value === value ? { selected: true } : {}) }, o.text))));

  const controls = h(
    'div',
    { class: 'cmp-controls' },
    h('div', { class: 'segmented', role: 'group', 'aria-label': 'Show' }, modes),
    c.themes.length > 1 ? select('Theme', c.themes.map((t, i) => ({ value: String(i), text: t })), String(theme), (v) => ((theme = Number(v)), draw())) : null,
    select('Vision', VISIONS.map((v) => ({ value: v.id, text: v.label })), vision, (v) => ((vision = v as Vision), draw())),
    h('label', { class: 'cmp-field cmp-check' }, h('input', { type: 'checkbox', onchange: (e: Event) => ((mark = (e.target as HTMLInputElement).checked), draw()) }), h('span', null, 'Mark changes')),
  );

  const dialog = masked(
    h(
      'dialog',
      { class: 'compare-dialog', 'aria-labelledby': 'cmp-title' },
      h(
        'header',
        { class: 'cmp-bar' },
        h('div', { class: 'cmp-head' }, h('h2', { id: 'cmp-title' }, 'Preview changes'), h('p', null, 'A specimen built from your tokens’ names, not your interface.')),
        h('button', { type: 'button', class: 'corner-btn cmp-close', 'aria-label': 'Close', onclick: () => dialog.close() }, icon('x')),
        controls,
        changeList(c),
      ),
      h('div', { class: 'cmp-scroll' }, stage),
    ),
  );
  dialog.addEventListener('close', () => {
    dialog.remove();
    opener?.focus?.();
  });
  document.body.append(dialog);
  draw();
  dialog.showModal();
  modes[1]!.focus();
}
