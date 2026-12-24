import { formatColor, lch, type ColorInfo } from '../color/format';
import { analyzePalette, passPoint, type EndId, type PaletteContrast } from '../contrast/analyze';
import { beyondEnds, rowEnds, withinEnds } from '../contrast/ends';
import { formatContrast } from '../contrast/metrics';
import { checkPalettes, type FlagKind, type ScaleFlag } from '../palette/checks';
import { columnOf, stacks, type Stack } from '../palette/columns';
import type { Palette, PaletteSet, Swatch } from '../palette/detect';
import type { Settings } from '../model/types';
import { ALL_THEMES, setPaletteIncluded, setPins, store, updateSettings, type AppState } from '../state/app';
import { contrastOf, type ContrastView } from '../state/contrast';
import { palettesOf } from '../state/palettes';
import { tokenColor } from '../semantic/pairs';
import { severest, withPolicy } from '../policy/rules';
import { preview } from '../state/preview';
import { changesShown, onlyChanges, themesOnScreen, type Changed, type ViewChanges } from '../state/changed';
import { displayGamut, paintAll, swatchCanvas } from './canvas';
import { collapsible, disclosure, isOpen } from './collapsible';
import { contrastControls, paletteContrast, parityPanel } from './contrast';
import { defaultAnchor } from '../curves/model';
import { openCurveEditor } from './curve-editor';
import { tierTitle } from '../model/tiers';
import { viewControls } from './loader';
import { h, icon, masked, pinButton, plural, segmentedPick, viewHead } from './dom';
import { promptButton } from './prompt-link';
import { FLAG_TIP, TIP } from './tips';
import { diagnosisFor } from './blocked';

/**
 * Base colors as a system: palettes on the same step scheme share one grid of
 * fixed-size units, so steps line up across palettes and missing steps show
 * as gaps. Each palette is a heading, its units, and its context underneath:
 * where each contrast level is first reached on each end, then one row per
 * OKLCH channel (ΔL, ΔC, ΔH) with the change between neighbouring steps and
 * that channel's curve control on the right. A row being edited with curves
 * is drawn from the live preview.
 */

const DIRECTION = { 'light-to-dark': 'light → dark', 'dark-to-light': 'dark → light', flat: 'no lightness order' } as const;

/** Scale checks about two neighbouring steps, shown between their columns in the ΔL row. */
const PAIR_KINDS = new Set<FlagKind>(['inversion', 'near-duplicate', 'uneven-lightness']);
type Channel = 'l' | 'c' | 'h';
const CHANNELS: Channel[] = ['l', 'c', 'h'];
const CHANNEL_NAME: Record<Channel, string> = { l: 'lightness', c: 'chroma', h: 'hue' };
/** Below this chroma a hue is too unstable to compare. */
const CHROMATIC = 0.04;
/** Checks shown on a unit itself, or by the grid's gaps, rather than as palette notes. */
const PLACED_KINDS = new Set<FlagKind>(['outside-gamut', 'p3', 'missing-steps']);
const PAIR_LABEL: Partial<Record<FlagKind, string>> = { inversion: 'Reversed', 'near-duplicate': 'Too close', 'uneven-lightness': 'Uneven' };

const FORMATS: { value: Settings['colorFormat']; label: string }[] = [
  { value: 'oklch', label: 'OKLCH' },
  { value: 'hex', label: 'Hex' },
  { value: 'rgb', label: 'RGB' },
];

/**
 * Columns: row labels | light end | one per step | dark end | row actions.
 * The end columns bracket every row with that palette's own ends.
 */
/** Row labels (◻ Light, ΔL…) sit at the start of the first step's column, so the grid starts with the first swatch. */
// Column 1 is the indent under the row toggle; rail labels sit at the start of the first step.
const LABEL_COL = 2;
const STEP_COL = 2;
/** The lines of a unit in the grid: swatch, name, value, LCH. */
const UNIT_LINES = 4;
/** After the steps: a filler that stretches rows to the container's width, then the row actions. */
const actionCol = (steps: number) => STEP_COL + steps;
/** Row ends span the filler and the actions column, so their lines and buttons reach the right edge. */
const endSpan = (steps: number) => `${actionCol(steps)} / span 2`;

type View = Pick<AppState, 'model' | 'paletteOverrides' | 'settings' | 'contrastEnds' | 'pins' | 'themes' | 'activeTheme'>;

/** Place a grid cell explicitly (rows and columns are 1-based). */
function at<T extends HTMLElement>(el: T, row: number, col: number | string, rowSpan = 1): T {
  el.style.gridRow = rowSpan > 1 ? `${row} / span ${rowSpan}` : String(row);
  el.style.gridColumn = String(col);
  return el;
}

/** A palette with preview colors in place of its own, re-checked like the real thing. */
function previewed(p: Palette, colors: ReadonlyMap<string, ColorInfo>, gamut: Settings['gamut']): Palette {
  const q: Palette = {
    ...p,
    swatches: p.swatches.map((s) => ({ ...s, info: colors.get(s.step) ?? s.info })),
    flags: p.flags.filter((f) => f.kind === 'unordered' || f.kind === 'missing-steps'),
  };
  checkPalettes([q], gamut);
  return q;
}

/**
 * The scales shown now, in the colors their tokens had in `s`: the same palettes and steps, whether or not
 * the files as loaded had them as scales (a reference that was given a value of its own is a base color only
 * since). A token without a color there is left out.
 */
function asIn(set: PaletteSet, s: AppState): PaletteSet {
  const recolor = (swatches: Swatch[]) =>
    swatches.flatMap((x) => {
      const info = tokenColor(s.model.tokens.get(x.token.id), s.model.settings.acceptLegacy);
      return info ? [{ ...x, info }] : [];
    });
  const palettes = set.palettes.flatMap((p) => {
    const swatches = recolor(p.swatches);
    return swatches.length ? [{ ...p, swatches, flags: p.flags.filter((f) => f.kind === 'unordered') }] : [];
  });
  checkPalettes(palettes.filter((p) => p.included), s.settings.gamut);
  return { ...set, palettes: palettes.map((p) => ({ ...p, flags: withPolicy(p.flags, s.settings.policy, (f) => `scale-${f.kind}`) })), loose: recolor(set.loose) };
}

/** Only the scales with a step that changed in a theme, each whole, and the single colors that did. */
function withChanges(set: PaletteSet, { tokens }: Changed, theme: number): PaletteSet {
  const did = (x: Swatch) => !!tokens.get(x.token.id)?.has(theme);
  return { ...set, palettes: set.palettes.filter((p) => p.included && p.swatches.some(did)), loose: set.loose.filter(did) };
}

export class TTPalettes extends HTMLElement {
  private unsubs: (() => void)[] = [];
  private reload = viewControls();
  private resize = new ResizeObserver(() => paintAll(this));
  private frame = 0;
  /** A copy that shows the files as first loaded: drawn once, by `copy`. */
  private copied = false;
  /** The scales last shown; in a copy, those of the view it copies. */
  private set?: PaletteSet;
  /** Of those, the ones drawn: all, or only those with a change. */
  private shown?: PaletteSet;

  /** The values this view shows, drawn from the state being read (see `reading`): their places come from the view itself (see mirror.ts). */
  copy(): HTMLElement {
    const c = document.createElement('tt-palettes') as TTPalettes;
    c.copied = true;
    c.set = this.set;
    c.shown = this.shown;
    c.render(store.get());
    return c;
  }

  connectedCallback() {
    this.resize.observe(this);
    if (this.copied) return;
    this.unsubs.push(
      store.select(
        (s): View => s,
        () => this.schedule(),
        (a, b) => a.model === b.model && a.paletteOverrides === b.paletteOverrides && a.settings === b.settings && a.contrastEnds === b.contrastEnds && a.pins === b.pins,
      ),
      // Curve drags update the preview many times a second: draw at most once per frame.
      preview.select((s) => s.colors, () => this.schedule()),
      this.reload.unsub,
      onlyChanges.subscribe(() => this.schedule()),
    );
  }

  disconnectedCallback() {
    this.unsubs.forEach((u) => u());
    this.unsubs = [];
    this.resize.disconnect();
    cancelAnimationFrame(this.frame);
  }

  /** How many of the colors changed, in the theme they are shown for. */
  changeCount({ tokens }: Changed): ViewChanges {
    const s = store.get();
    const theme = themesOnScreen(s)[0]!;
    const all = this.set ? [...this.set.palettes.filter((p) => p.included).flatMap((p) => p.swatches), ...this.set.loose] : [];
    return { n: all.filter((x) => tokens.get(x.token.id)?.has(theme)).length, total: all.length, what: 'color', theme: s.themeModels.length > 1 ? s.themeModels[theme]!.theme.name : undefined };
  }

  private schedule() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.render(store.get());
    });
  }

  private render(v: View) {
    const set = this.copied && this.set ? asIn(this.set, store.get()) : palettesOf(store.get());
    this.set = set;
    const changed = this.copied ? undefined : changesShown(store.get(), (c) => this.changeCount(c));
    const drawn = this.copied ? (this.shown ? asIn(this.shown, store.get()) : set) : changed ? withChanges(set, changed, themesOnScreen(store.get())[0]!) : set;
    this.shown = drawn;
    const contrast = contrastOf(store.get());
    const { settings } = v;
    const shown = displayGamut(settings.gamut);
    const included = set.palettes.filter((p) => p.included);
    const total = included.reduce((n, p) => n + p.swatches.length, 0) + set.loose.length;
    const scroll = [...this.querySelectorAll('.sys-scroll')].map((el) => el.scrollLeft);

    // Why there are no base colors, or fewer than the files hold, and where that is handled.
    const diag = diagnosisFor('base', total, 'No colors to show');
    this.replaceChildren(
      viewHead(masked(h('span', null, tierTitle(v.model, 'base'))), {
        summary: total ? `${plural(included.length, 'palette')} · ${plural(total, 'color')}` : null,
        actions: this.reload.el,
      }),
      diag.line ?? '',
      diag.empty ?? '',
      total && settings.contrast.length ? contrastControls(settings, set, contrast) : '',
      h(
        'div',
        { class: 'palettes-body' },
        // How the palettes below are drawn: these belong to this view, so they sit on top of its colors, not in the header.
        total ? h('div', { class: 'toolbar palette-display', role: 'group', 'aria-label': 'Color display' }, this.formatToggle(settings.colorFormat), this.gamutSelect(settings.gamut)) : null,
        v.themes.length > 1 && v.activeTheme === ALL_THEMES && !diag.empty
          ? h('p', { class: 'note' }, 'Colors are shown for the first theme, ', masked(h('b', null, v.themes[0]!.name)), '. Pick a theme in the sidebar to see its own.')
          : null,
        settings.gamut === 'p3' && shown === 'srgb' && !diag.empty ? h('p', { class: 'note' }, "This screen can't show Display P3, so colors marked P3 are drawn mapped to sRGB.") : null,
        // Colors written as CSS strings are a legacy form: read only with legacy formats on, as legacy files are.
        set.legacySkipped && !diag.empty
          ? h(
              'p',
              { class: total ? 'note' : 'empty' },
              `${plural(set.legacySkipped, 'color')} ${set.legacySkipped === 1 ? 'is' : 'are'} written as CSS strings (such as "#0c1927"), an older form DTCG 2025.10 replaced with color objects, so ${set.legacySkipped === 1 ? 'it is' : 'they are'} left out of these checks. `,
              h('button', { type: 'button', class: 'link', onclick: () => updateSettings({ acceptLegacy: true }) }, 'Accept legacy formats'),
              ' to check them; the Issues view lists each with a fix that converts it.',
            )
          : total === 0 && !diag.empty
            ? h('p', { class: 'empty' }, 'No colors found here. This view shows color tokens that hold a value rather than a reference.')
            : null,
        // The scale findings have no one-click fix: one findings report for all of them.
        scaleFindings(included) ? h('div', { class: 'prompt-row scale-findings', 'data-slot': 'scale-findings' }, h('span', { class: 'prompt-row-text' }, `${plural(scaleFindings(included), 'scale finding')} ${scaleFindings(included) === 1 ? 'needs' : 'need'} your change`), promptButton({ scales: true })) : null,
        this.systems(drawn.palettes, settings, shown, contrast),
        parityPanel(contrast, included),
        drawn.loose.length ? this.loose(drawn, settings, shown) : null,
      ),
    );
    // Keep each grid's horizontal position across re-renders (curve drags re-render often).
    this.querySelectorAll('.sys-scroll').forEach((el, i) => (el.scrollLeft = scroll[i] ?? 0));
    requestAnimationFrame(() => paintAll(this));
  }

  private formatToggle(current: Settings['colorFormat']) {
    return segmentedPick('Format', FORMATS.map((f) => ({ ...f, tip: TIP.formats[f.value] })), current, (colorFormat) => updateSettings({ colorFormat }));
  }

  private gamutSelect(current: Settings['gamut']) {
    const gamuts: { value: Settings['gamut']; label: string }[] = [
      { value: 'srgb', label: 'sRGB' },
      { value: 'p3', label: 'Display P3' },
    ];
    return segmentedPick('Target', gamuts, current, (gamut) => updateSettings({ gamut }), TIP.gamut);
  }

  /** One step scheme: column headers, then each palette as a block of rows. */
  /** Every palette in file order: each in its step grid (collapsible), excluded ones as a single row in place. */
  private systems(all: Palette[], settings: Settings, shown: Settings['gamut'], contrast: ContrastView) {
    // The global ends scope every row: columns come from the steps within them.
    const whole = new Map(all.map((p) => [p.id, p]));
    // A copy keeps every step: which ones show is up to the view it copies, whose ends can be others.
    const { stacks: list, orphans } = stacks(all.map((p) => (p.included && !this.copied ? (contrast.within.get(p.id) ?? p) : p)));
    return [
      ...list.map((g) => this.system(g, settings, shown, contrast, whole)),
      orphans.length ? this.system({ columns: [], palettes: [], members: orphans }, settings, shown, contrast, whole) : null,
    ];
  }

  private system(g: Stack, settings: Settings, shown: Settings['gamut'], contrast: ContrastView, whole: Map<string, Palette>) {
    const cells: HTMLElement[] = [];
    if (g.columns.length) {
      g.columns.forEach((c, i) => cells.push(at(h('span', { class: 'col-head', 'data-tip': TIP.step }, c), 1, STEP_COL + i)));
      cells.push(at(h('span', { class: 'col-corner col-end' }), 1, endSpan(g.columns.length)));
    }
    let row = 2;
    const editing: ReadonlyMap<string, ReadonlyMap<string, ColorInfo>> = this.copied ? new Map() : preview.get().colors;
    for (const original of g.members) {
      if (!original.included) {
        row = this.hiddenRow(cells, row, g.columns.length, original);
        continue;
      }
      const live = editing.get(original.id);
      // Preview colors follow the whole palette's steps; trim to the ends after applying them.
      const full = live ? previewed(whole.get(original.id)!, live, settings.gamut) : whole.get(original.id)!;
      const p = live ? withinEnds(full, contrast.ends) : original;
      const past = beyondEnds(full, contrast.ends);
      // A row's own ends follow its colors, so a previewed row gets them re-derived.
      // So does a copy's, whose scales are its own.
      const own = !!live || this.copied;
      const ends = own ? rowEnds(p, contrast.ends, settings.gamut) : (contrast.rowEnds.get(p.id) ?? contrast.ends);
      const result = own && contrast.levels.length ? analyzePalette(p, ends, contrast.levels) : contrast.results.get(p.id);
      // The row's pin (one at most), shared with the curve editor; by default the step a curve edit starts from.
      const pins = store.get().pins[original.id] ?? (p.swatches.length ? [p.swatches[defaultAnchor(p)]!.step] : []);
      row = this.paletteRows(cells, row, g.columns, (step) => columnOf(g, original.id, step), p, !!live, settings, shown, contrast, result, past, pins);
    }
    // A grid of hidden palettes only (nothing shown) has no step columns: just names and eyes.
    const style = g.columns.length ? `--cols: ${g.columns.length}` : 'grid-template-columns: minmax(15rem, max-content) minmax(0, 1fr) var(--action-w)';
    return masked(h('div', { class: 'sys-scroll' }, h('div', { class: 'sys-grid', style }, cells)));
  }

  /** A palette's rows: heading, units, a contrast row per end, ΔL/ΔC/ΔH, then notes. Returns the next free row. */
  private paletteRows(
    cells: HTMLElement[],
    row: number,
    columns: string[],
    /** The column a step sits in (its own name, or where its lightness placed it). */
    place: (step: string) => string,
    p: Palette,
    live: boolean,
    settings: Settings,
    shown: Settings['gamut'],
    contrast: ContrastView,
    result: PaletteContrast | undefined,
    past: { step: string; end: EndId }[],
    pins: readonly string[],
  ): number {
    const col = new Map(columns.map((c, i) => [c, STEP_COL + i]));
    const colOf = (step: string) => col.get(place(step))!;
    const actions = actionCol(columns.length);
    const ends = endSpan(columns.length);
    const byColumn = new Map(p.swatches.map((s) => [place(s.step), s]));
    const offScale = new Map(p.flags.filter((f) => f.kind === 'unordered').flatMap((f) => f.steps.map((step) => [step, f] as const)));
    const endIds: EndId[] = result && contrast.levels.length ? ['light', 'dark'] : [];
    const notes = p.flags.filter((f) => !PAIR_KINDS.has(f.kind) && !PLACED_KINDS.has(f.kind) && !(f.kind === 'unordered' && f.steps.length));
    const details = paletteContrast(p, result, contrast);

    const key = `palette:${p.id}`;
    const open = isOpen(key, true);
    const toggle = disclosure({ key, open: true, label: p.name, tip: open ? TIP.collapseRow : TIP.expandRow, onToggle: () => this.schedule() });
    cells.push(at(this.heading(p, live, past, open, toggle), row, `1 / ${actions}`));
    cells.push(at(h('span', { class: 'row-end heading-end' }), row, ends));
    row++;
    // Collapsed: the heading alone, with its checks still counted.
    if (!open) {
      cells.push(at(h('span', { class: 'row-sep' }), row, '1 / -1'));
      return row + 1;
    }

    // The row's units. Every column is a step some row in the system
    // has, so a step this row lacks is a gap, wherever it falls. Each unit
    // spans the same UNIT_LINES rows (swatch, name, value, LCH), so the
    // longest name or value in the row sets that line's height for all.
    columns.forEach((c, i) => {
      const s = byColumn.get(c);
      cells.push(at(s ? this.unit(s, settings, shown, offScale.get(c), { pinned: pins.includes(s.step), toggle: () => setPins(p.id, pins.includes(s.step) ? [] : [s.step]) }) : h('div', { class: 'unit-gap', 'data-tip': TIP.missingStep }), row, STEP_COL + i, UNIT_LINES));
    });
    row += UNIT_LINES;

    // Contrast: only where each level is first reached, as a heavy edge facing the failing steps.
    for (const end of endIds) {
      const marks = new Map<number, { side: 'start' | 'end'; badges: HTMLElement[] }>();
      for (const level of contrast.levels) {
        const pp = passPoint(p, result!, end, level);
        if (!pp) continue;
        const c = colOf(pp.step);
        const score = result!.scores[pp.step]?.[end][level.metric] ?? 0;
        const m = marks.get(c) ?? { side: pp.side, badges: [] };
        // Levels run highest first: where a higher one is already marked at this step, it covers this one too.
        const top = m.side === pp.side ? m.badges[0] : undefined;
        if (top) {
          top.setAttribute('aria-label', `${top.getAttribute('aria-label')}; also ${level.badge}`);
          continue;
        }
        // The arrow points the way the passing steps run from here.
        const arrow = h('span', { class: 'lvl-arrow', 'aria-hidden': 'true' }, pp.side === 'start' ? '→' : '←');
        const passing = pp.side === 'start' ? 'this step and those after it pass' : 'this step and those before it pass';
        m.badges.push(
          h(
            'span',
            { class: 'lvl', 'aria-label': `${level.badge}: ${passing}`, 'data-tip': `${level.badge} from ${pp.step} (${formatContrast(score, level.metric)})` },
            pp.side === 'start' ? [level.badge, arrow] : [arrow, level.badge],
          ),
        );
        marks.set(c, m);
      }
      cells.push(
        at(
          h('span', { class: 'rail-label', 'data-tip': TIP.rangeOn }, h('span', { 'aria-hidden': 'true' }, end === 'light' ? '◻ ' : '◼ '), end === 'light' ? 'Light' : 'Dark'),
          row,
          LABEL_COL,
        ),
      );
      columns.forEach((_, i) => {
        const m = marks.get(STEP_COL + i);
        cells.push(at(h('span', { 'data-slot': `rail:${p.id}:${end}:${byColumn.get(columns[i]!)?.step ?? columns[i]}`, class: `rail-cell${i === 0 ? ' labelled' : ''}${m ? ` mark ${m.side === 'start' ? 'pp-l' : 'pp-r'}` : ''}` }, m?.badges ?? null), row, STEP_COL + i));
      });
      cells.push(at(h('span', { class: 'row-end' }), row, ends));
      row++;
    }

    // Lightness, Chroma, Hue: the change between neighbouring steps, on the boundary between their columns.
    const pairs = p.flags.filter((f) => PAIR_KINDS.has(f.kind));
    for (const ch of CHANNELS) {
      cells.push(at(h('span', { class: 'rail-label delta', 'data-tip': TIP.delta[ch] }, CHANNEL_NAME[ch][0]!.toUpperCase() + CHANNEL_NAME[ch].slice(1)), row, LABEL_COL));
      columns.forEach((_, i) => cells.push(at(h('span', { class: 'rail-cell' }), row, STEP_COL + i)));
      // Each change sits on the left edge of the right-hand unit of the pair.
      const seq = p.swatches.map((s) => ({ info: s.info, step: s.step, at: colOf(s.step) }));
      seq.forEach((s, i) => {
        const a = seq[i - 1];
        if (!a) return;
        const hits = ch === 'l' ? pairs.filter((f) => f.steps.includes(a.step) && f.steps.includes(s.step)) : [];
        cells.push(
          at(
            h(
              'span',
              { class: 'gap-item', 'data-slot': `gap:${p.id}:${ch}:${s.step}` },
              hits.length
                ? hits.map((f) => h('span', { class: 'punch', 'data-tip': FLAG_TIP[f.kind] }, PAIR_LABEL[f.kind] ?? f.kind))
                : h('span', { class: 'dl', 'data-tip': TIP.delta[ch] }, delta(ch, a.info, s.info)),
            ),
            row,
            s.at,
          ),
        );
      });
      cells.push(
        at(
          h(
            'span',
            { class: 'row-end' },
            h(
              'button',
              { type: 'button', class: 'icon-btn curve-btn', 'aria-label': `Edit ${CHANNEL_NAME[ch]} curve`, 'data-tip': TIP.curveFor[ch], 'data-curve': `${p.id}:${ch}`, onclick: () => openCurveEditor(p.id, ch) },
              icon('curve'),
            ),
          ),
          row,
          ends,
        ),
      );
      row++;
    }

    if (notes.length || details) {
      cells.push(
        at(
          h(
            'div',
            { class: 'row-notes', 'data-slot': `notes:${p.id}` },
            h(
              'div',
              { class: 'row-notes-inner' },
              notes.length ? h('ul', { class: 'flags' }, notes.map((f) => h('li', { class: f.severity, 'data-tip': FLAG_TIP[f.kind] }, f.message))) : null,
              details,
            ),
          ),
          row,
          `${STEP_COL} / -1`,
        ),
      );
      row++;
    }
    cells.push(at(h('span', { class: 'row-sep' }), row, '1 / -1'));
    return row + 1;
  }

  /** Heading above a palette's units: its identity, and the eye that hides it from the system. */
  private heading(p: Palette, live: boolean, past: { step: string; end: EndId }[], open = true, toggle?: HTMLElement) {
    return h(
      'div',
      { class: `row-heading${live ? ' live' : ''}`, 'data-palette': p.id, 'data-slot': `heading:${p.id}` },
      h(
        'div',
        { class: 'row-heading-inner' },
        toggle ?? null,
        h('h3', null, p.name),
        h('span', { class: 'meta', 'data-tip': TIP.paletteMeta }, `${plural(p.swatches.length, 'step')} · ${DIRECTION[p.direction]}`),
        past.length ? h('span', { class: 'outl', 'data-tip': TIP.pastEnds }, `${past.length} past the ends`) : null,
        live ? h('span', { class: 'outl', 'data-tip': TIP.previewRow }, 'Preview') : null,
        open ? null : this.flagSummary(p),
        h('button', { type: 'button', class: 'link small', 'data-tip': TIP.notBase, onclick: () => setPaletteIncluded(p.id, false) }, 'Exclude from checks'),
      ),
    );
  }

  /** On a collapsed row, how many scale flags it has, so problems stay visible. */
  private flagSummary(p: Palette) {
    const counted = p.flags.filter((f) => f.severity !== 'info');
    return counted.length ? h('span', { class: `chip ${severest(counted.map((f) => f.severity))}` }, `${plural(counted.length, 'flag')}`) : null;
  }

  /** One token as a fixed-size unit: its color, and the checks about its value alone. */
  /** `pin`: the step's pin toggle in a palette row; 'named' shows the name alone, as in a series. Without it the unit has no name: a single color's id is its heading. */
  private unit(s: Swatch, settings: Settings, shown: Settings['gamut'], offScale?: ScaleFlag, pin?: { pinned: boolean; toggle: () => void } | 'named') {
    const value = formatColor(s.info, settings.colorFormat);
    const r = lch(s.info);
    const gamut = !s.info.inP3
      ? { cls: 'warn-chip', text: 'Out of P3', tip: TIP.gamutOut }
      : !s.info.inSrgb
        ? settings.gamut === 'srgb'
          ? { cls: 'warn-chip', text: 'Out of sRGB', tip: TIP.gamutOutSrgb }
          : { cls: 'outl', text: 'P3', tip: TIP.gamutP3 }
        : undefined;
    // Click (or Enter) copies the token's name and value; the icon confirms it.
    const copyIcon = h('span', { class: 'copy-mark', 'aria-hidden': 'true' }, icon('copy'));
    const copy = async () => {
      try {
        await navigator.clipboard.writeText(`${s.token.id}: ${value.text}`);
      } catch {
        return;
      }
      copyIcon.replaceChildren(icon('check'));
      unit.classList.add('copied');
      setTimeout(() => {
        copyIcon.replaceChildren(icon('copy'));
        unit.classList.remove('copied');
      }, 1200);
    };
    const unit = h(
      'div',
      {
        class: 'unit',
        'data-slot': `unit:${s.token.id}`,
        role: 'button',
        tabindex: '0',
        'aria-label': `Copy ${s.token.id}`,
        onclick: copy,
        onkeydown: (e: KeyboardEvent) => {
          if (e.target === unit && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            void copy();
          }
        },
      },
      h(
        'div',
        { class: 'unit-fill', 'data-tip': TIP.copyUnit },
        swatchCanvas(s.info, shown, false),
        copyIcon,
        offScale ? h('span', { class: 'punch id-chip', 'data-tip': FLAG_TIP.unordered }, 'Off-scale') : null,
        gamut ? h('span', { class: `${gamut.cls} value-chip`, 'data-tip': gamut.tip }, gamut.cls === 'warn-chip' ? icon('alert-triangle') : null, gamut.text) : null,
      ),
      h(
        'div',
        { class: 'unit-val' },
        pin ? h('span', { class: 'unit-name' }, h('span', { 'data-tip': TIP.unitName }, s.step), pin === 'named' ? null : pinButton(pin.pinned, s.step, TIP.pinUnit, pin.toggle)) : null,
        h('code', { class: 'value', 'data-tip': TIP.value }, value.approx ? h('span', { class: 'outl', 'data-tip': TIP.approx }, '≈') : null, value.text),
        h('span', { class: 'lch' }, h('span', { 'data-tip': TIP.l }, r.l), h('span', { 'data-tip': TIP.c }, r.c), h('span', { 'data-tip': TIP.h }, r.h)),
      ),
    );
    return unit;
  }

  /**
   * Base colors outside any scale, as the file groups them: colors that share
   * a group (`brand.sky`, `brand.sun`) form a series in one row; a color alone
   * in its group is a single, in a row of its own. In file order.
   */
  private loose(set: PaletteSet, settings: Settings, shown: Settings['gamut']) {
    const groups = new Map<string, Swatch[]>();
    for (const s of set.loose) {
      const parent = s.token.path.slice(0, -1).join('.');
      groups.set(parent, [...(groups.get(parent) ?? []), s]);
    }
    const rows = [...groups].map(([parent, swatches]) =>
      swatches.length > 1 && parent
        ? collapsible({
            variant: 'row',
            class: 'loose-series',
            key: `loose:${parent}`,
            open: true,
            summary: [h('h3', null, parent), h('span', { class: 'meta' }, `${plural(swatches.length, 'color')} · a series, not a scale`)],
            content: () =>
              h(
                'div',
                { class: 'unit-row' },
                swatches.map((s) => h('div', { class: 'unit-named' }, this.unit(s, settings, shown, undefined, 'named'))),
              ),
          })
        : swatches.map((s) =>
            h(
              'div',
              { class: 'loose-single' },
              h('div', { class: 'loose-single-head' }, h('h3', null, s.token.id), h('span', { class: 'meta' }, 'Single color')),
              h('div', { class: 'unit-named' }, this.unit(s, settings, shown)),
            ),
          ),
    );
    return h(
      'section',
      { class: 'loose' },
      h('div', { class: 'palette-head' }, h('h3', null, 'Other colors'), h('span', { class: 'meta' }, 'Colors that are not part of a scale, grouped as in the file')),
      masked(h('div', { class: 'loose-rows' }, rows)),
    );
  }

  /** A palette left out of the checks: one row in its place in the stack, with the action to include it. */
  private hiddenRow(cells: HTMLElement[], row: number, cols: number, p: Palette): number {
    const actions = actionCol(cols);
    cells.push(
      at(
        h(
          'div',
          { class: 'row-heading collapsed', 'data-palette': p.id },
          h(
            'div',
            { class: 'row-heading-inner' },
            h('h3', null, p.name),
            h('span', { class: 'meta' }, `${plural(p.swatches.length, 'color')} · excluded from checks${p.excludedReason ? `: ${p.excludedReason}` : ''}`),
            h('button', { type: 'button', class: 'link small', 'data-tip': TIP.treatAsBase, onclick: () => setPaletteIncluded(p.id, true) }, 'Include in checks'),
          ),
        ),
        row,
        `1 / ${actions}`,
      ),
    );
    cells.push(at(h('span', { class: 'row-end heading-end' }), row, endSpan(cols)));
    cells.push(at(h('span', { class: 'row-sep' }), row + 1, '1 / -1'));
    return row + 2;
  }

}

/** The change in one OKLCH channel from step `a` to step `b`: |ΔL| on 0–100, signed ΔC, signed ΔH in degrees. */
function delta(ch: Channel, a: ColorInfo, b: ColorInfo): string {
  const sign = (v: number, digits: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(digits)}`;
  if (ch === 'l') return (Math.abs(b.oklch.l - a.oklch.l) * 100).toFixed(1);
  if (ch === 'c') return sign(b.oklch.c - a.oklch.c, 3);
  const grey = (x: ColorInfo) => Number.isNaN(x.oklch.h) || x.oklch.c < CHROMATIC;
  if (grey(a) || grey(b)) return '–';
  return `${sign(((((b.oklch.h - a.oklch.h) % 360) + 540) % 360) - 180, 0)}°`;
}

/** Scale findings that need a change (alerts and warnings, as the policy sets them) across the checked palettes. */
const scaleFindings = (palettes: readonly { flags: readonly { severity: string }[] }[]) => palettes.reduce((n, p) => n + p.flags.filter((f) => f.severity !== 'info').length, 0);
