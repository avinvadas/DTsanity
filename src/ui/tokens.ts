import { colorInfo, formatColor } from '../color/format';
import type { Model, Settings, Token } from '../model/types';
import { ALL_THEMES, store, type AppState } from '../state/app';
import { changesShown, onlyChanges, themeOnScreen, themesOnScreen, type Changed, type ViewChanges } from '../state/changed';
import type { ThemeModel } from '../themes/merge';
import { displayGamut, paintAll, swatchCanvas } from './canvas';
import { h, icon, masked, plural, soft, viewHead } from './dom';
import { changedLines, colorValues, prettyJson } from './json-view';
import { viewControls } from './loader';
import { choiceControl, keepChoiceFocus } from './review';
import { TIP } from './tips';
import { diagnosisFor } from './blocked';

const PAGE = 300;

/** Short, readable text for a token value; colors use the chosen display format. */
export function formatValue(v: unknown, format: Settings['colorFormat'] = 'oklch'): string {
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    const o = v as Record<string, unknown>;
    if (typeof o.colorSpace === 'string' && Array.isArray(o.components)) {
      const info = colorInfo(o);
      if (info) {
        const f = formatColor(info, format);
        return f.approx ? `≈ ${f.text}` : f.text;
      }
      return `${o.colorSpace}(${o.components.join(' ')})`;
    }
    if (typeof o.value === 'number' && typeof o.unit === 'string' && Object.keys(o).length === 2) return `${o.value}${o.unit}`;
  }
  const s = JSON.stringify(v) ?? String(v);
  return s.length > 90 ? `${s.slice(0, 89)}…` : s;
}

export class TTTokens extends HTMLElement {
  private unsub?: () => void;
  private unsubOnly?: () => void;
  private reload = viewControls();
  private model?: Model;
  private format: Settings['colorFormat'] = 'oklch';
  private query = '';
  private type = '';
  private limit = PAGE;
  private table = h('table', { class: 'tokens' });
  private head = h('thead');
  // Thumbnails are painted once they have a size: when the view is shown or its width changes.
  // From the view, not its table: in a copy the cells move to another table (see mirror.ts).
  private resize = new ResizeObserver(() => paintAll(this));
  /** In the all-themes view: one model per theme, shown as one column each. */
  private themes: ThemeModel[] = [];
  private summary = h('p', { class: 'summary' });
  private blocked = h('div', { class: 'blocked-slot' });
  private typeSelect = h('select', { 'aria-label': 'Filter by type' });

  /** A copy that shows the files as first loaded: drawn once, by `copy`. */
  private copied = false;
  /** In a copy: the tokens to draw, those listed in the view it copies. */
  private only?: Set<string>;
  /** The tokens listed now. */
  private listed: string[] = [];

  /** The values this view shows, drawn from the state being read (see `reading`): their places come from the view itself (see mirror.ts). */
  copy(): HTMLElement {
    const c = document.createElement('tt-tokens') as TTTokens;
    c.copied = true;
    // The tokens listed here, whatever the filter would find in their original values.
    c.only = new Set(this.listed);
    c.build();
    c.update(store.get());
    return c;
  }

  connectedCallback() {
    this.resize.observe(this);
    if (this.copied) return;
    this.build();
    this.unsub = store.select(
      (s) => s,
      (s) => keepChoiceFocus(this, () => this.update(s)),
      (a, b) => a.model === b.model && a.settings.colorFormat === b.settings.colorFormat && a.settings.gamut === b.settings.gamut && a.themeModels === b.themeModels && a.activeTheme === b.activeTheme,
    );
    this.unsubOnly = onlyChanges.subscribe(() => ((this.limit = PAGE), this.renderRows()));
  }

  private build() {
    const search = h('input', { type: 'search', placeholder: 'Filter by name or value', 'aria-label': 'Filter tokens', value: this.query });
    search.addEventListener('input', () => {
      this.query = search.value.trim().toLowerCase();
      this.limit = PAGE;
      this.renderRows();
    });
    this.typeSelect.addEventListener('change', () => {
      this.type = this.typeSelect.value;
      this.limit = PAGE;
      this.renderRows();
    });

    this.replaceChildren(
      viewHead('Tokens list', { summary: masked(this.summary), actions: this.reload.el }),
      // Files whose tokens aren't listed, and where to fix them: kept current as files change.
      this.blocked,
      h('div', { class: 'toolbar' }, masked(search), masked(this.typeSelect)),
      masked(
        h(
          'div',
          { class: 'table-wrap' },
          this.table,
        ),
      ),
    );
  }

  private update({ model, settings, themeModels, activeTheme }: AppState) {
    this.model = model;
    this.format = settings.colorFormat;
    this.themes = activeTheme === ALL_THEMES && themeModels.length > 1 ? themeModels : [];
    this.renderHead();
    this.renderTypes();
    this.renderRows();
    // Why there are no tokens, or fewer than the files hold, and where that is handled: in place of the table when empty.
    const diag = diagnosisFor('tokens', this.tokens().length, 'No tokens to show');
    this.blocked.replaceChildren(diag.empty ?? diag.line ?? '');
    this.toggleAttribute('data-empty-view', !!diag.empty);
  }

  private renderHead() {
    const cols = this.themes.length
      ? this.themes.map((t) => h('th', null, t.theme.name))
      : [h('th', { 'data-tip': TIP.colValue }, 'Value'), h('th', { 'data-tip': TIP.colResolved }, 'Resolved')];
    this.head.replaceChildren(h('tr', null, cols));
  }

  disconnectedCallback() {
    this.resize.disconnect();
    this.unsub?.();
    this.unsubOnly?.();
    this.reload.unsub();
  }

  private renderTypes() {
    const types = [...new Set([...(this.model?.tokens.values() ?? [])].map((t) => t.type ?? '(no type)'))].sort();
    if (this.type && !types.includes(this.type)) this.type = '';
    this.typeSelect.replaceChildren(
      h('option', { value: '' }, 'All types'),
      ...types.map((t) => h('option', { value: t, selected: t === this.type }, t)),
    );
  }

  /** Tokens to list: the active model's, or every theme's (each id once, in first-seen order). */
  private tokens(): Token[] {
    if (!this.themes.length) return [...(this.model?.tokens.values() ?? [])].sort((a, b) => a.order - b.order);
    const seen = new Map<string, Token>();
    for (const { model } of this.themes) {
      for (const t of [...model.tokens.values()].sort((a, b) => a.order - b.order)) if (!seen.has(t.id)) seen.set(t.id, t);
    }
    return [...seen.values()];
  }

  /** How many of the tokens changed, in the themes on screen. */
  changeCount({ tokens }: Changed): ViewChanges {
    const s = store.get();
    const all = this.tokens();
    const themes = themesOnScreen(s);
    return { n: all.filter((t) => themes.some((i) => tokens.get(t.id)?.has(i))).length, total: all.length, what: 'token', theme: themeOnScreen(s) };
  }

  /** In a review: under each token, whose value it has in each theme, and the ways to change that. */
  private withChoices(rows: HTMLElement, id: string, themes: number[], changed: boolean): HTMLElement {
    if (!changed || this.copied) return rows;
    const across = !this.themes.length || !!rows.querySelector('.boxes > td[colspan]');
    const controls = themes.map((i) => choiceControl(id, i, across && themes.length > 1 ? (this.themes[i]?.theme.name ?? null) : null));
    if (!controls.some(Boolean)) return rows;
    rows.append(
      h('tr', { class: 'review-row' }, across ? h('td', { colspan: this.themes.length || 2, 'data-slot': `choice:${id}` }, controls) : controls.map((c, i) => h('td', { 'data-slot': `choice:${id}:${i}` }, c))),
    );
    return rows;
  }

  private renderRows() {
    const all = this.tokens();
    const q = this.query;
    const s = store.get();
    const changed = this.only ? undefined : changesShown(s, (c) => this.changeCount(c));
    const themes = themesOnScreen(s);
    const rows = all.filter(
      (t) =>
        this.only?.has(t.id) ??
        ((!changed || themes.some((i) => changed.tokens.get(t.id)?.has(i))) &&
        (!this.type || (t.type ?? '(no type)') === this.type) &&
        (!q || t.id.toLowerCase().includes(q) || formatValue(t.rawValue).toLowerCase().includes(q))),
    );
    const shown = this.only ? rows : rows.slice(0, this.limit);
    this.listed = shown.map((t) => t.id);
    this.summary.replaceChildren(rows.length === all.length ? plural(all.length, 'token') : `${rows.length} of ${plural(all.length, 'token')}`);
    if (rows.length > shown.length) {
      this.summary.append(' · ', h('button', { class: 'link', onclick: () => ((this.limit = Infinity), this.renderRows()) }, `Show all ${rows.length}`));
    }
    this.table.replaceChildren(this.head, ...shown.map((t) => this.withChoices(this.themes.length ? themedRow(t, this.themes, this.format) : row(t, this.format), t.id, themes, !!changed)));
    requestAnimationFrame(() => paintAll(this));
    // Column headings only over columns: not when every token listed shows as code.
    this.head.hidden = shown.length > 0 && !this.table.querySelector('.boxes > td:not([colspan])');
  }
}

/** The version picked for each token shown as code, kept while the list redraws. */
const picked = new Map<string, string>();
/** The tokens whose code is open; closed until asked for. */
const opened = new Set<string>();

/** Whether a value needs a code block: a structure with no short text of its own. */
function isStructure(v: unknown, format: Settings['colorFormat']): boolean {
  return !!v && typeof v === 'object' && /^[[{]/.test(formatValue(v, format)) && (JSON.stringify(v)?.length ?? 0) > 40;
}

/** A token's own rows: its name and type across the table, then its values under the column headings, or as code. */
function tokenRows(t: Token, broken: boolean, cols: number, values: HTMLElement) {
  return h(
    'tbody',
    { class: broken ? 'broken' : undefined },
    h(
      'tr',
      { class: 'file-row' },
      h(
        'th',
        { class: 'file-name', colspan: cols, scope: 'rowgroup' },
        h(
          'span',
          null,
          h('code', null, soft(t.id)),
          h('small', { class: 'token-type', 'data-tip': t.type ? undefined : TIP.noType }, t.type ?? 'no type'),
          t.extendedFrom ? h('small', { class: 'tag', 'data-tip': TIP.extendedFrom }, 'from ', soft(t.extendedFrom)) : null,
          t.deprecated ? h('small', { class: 'tag warn', 'data-tip': TIP.deprecated }, 'deprecated') : null,
        ),
      ),
    ),
    values,
  );
}

const alias = (t: Token) => (t.aliasOf ? h('code', { class: 'alias', 'data-tip': TIP.alias }, '→ ', soft(`{${t.aliasOf}}`)) : null);
const unresolved = () => h('em', { 'data-tip': TIP.unresolved }, 'unresolved');
const missing = () => h('em', { 'data-tip': TIP.notInTheme }, 'not in this theme');

/** A small thumbnail of a color value: a DTCG color, or a CSS color string. Nothing for any other value. */
function thumb(v: unknown): HTMLElement | null {
  if (typeof v === 'string' ? !/^(#|[a-z-]+\()/i.test(v) : !(v && typeof v === 'object' && 'colorSpace' in v)) return null;
  const info = colorInfo(v, true);
  return info ? h('span', { class: 'color-thumb' }, swatchCanvas(info, displayGamut(store.get().settings.gamut), false)) : null;
}

const text = (v: unknown, format: Settings['colorFormat']) => {
  const code = h('code', null, soft(formatValue(v, format)));
  const swatch = thumb(v);
  return swatch ? h('span', { class: 'color-value' }, swatch, code) : code;
};

/** One version of a token shown as code: a theme's, or the value as written or resolved. */
interface Version {
  id: string;
  label: string;
  tip?: string;
  /** Undefined when the theme doesn't define the token. */
  token?: Token;
  /** The value shown; undefined when it can't be resolved. */
  value?: unknown;
  /** Shown as a reference when the version is one. */
  alias?: boolean;
}

/**
 * A token whose value is a structure: readable code. Versions that differ get
 * a control over it (a dropdown of themes, sorted into those that differ from
 * the first and those that don't; Value and Resolved side by side), and the
 * lines that differ are marked. When every version is the same, that is said
 * instead: a control that changes nothing looks broken.
 */
function codeRow(id: string, versions: Version[], cols: number) {
  const code = (v: Version) => (v.value === undefined ? '' : prettyJson(v.value));
  const base = versions.find((v) => v.token) ?? versions[0]!;
  const baseCode = code(base);
  const differs = (v: Version) => v !== base && (!v.token || code(v) !== baseCode || v.token.aliasOf !== base.token?.aliasOf);
  const different = versions.filter(differs);
  const note = h('span', { class: 'version-note', 'aria-live': 'polite' });
  const content = h('div', { class: 'version' });
  const changes = (v: Version) => (v.value === undefined || v === base ? [] : changedLines(baseCode, code(v)));
  const say = (v: Version) => {
    const changed = changes(v);
    const n = changed.filter(Boolean).length;
    note.textContent =
      versions.length < 2 || !versions[0]!.alias
        ? ''
        : !different.length
          ? `Same in all ${plural(versions.length, 'theme')}`
          : v === base
            ? versions.length === 2
              ? 'The other theme differs'
              : `${different.length} of ${plural(versions.length - 1, 'other theme')} ${different.length === 1 ? 'differs' : 'differ'}`
            : !differs(v)
              ? 'Same as the first theme'
              : n
                ? `${plural(n, 'line')} ${n === 1 ? 'differs' : 'differ'} from the first theme`
                : 'Differs from the first theme';
  };
  const show = (v: Version) => {
    say(v);
    const changed = changes(v);
    const colors = v.value === undefined ? [] : colorValues(code(v));
    content.replaceChildren(
      ...([
        v.token && v.alias ? alias(v.token) : null,
        !v.token
          ? h('p', null, missing())
          : v.value === undefined
            ? h('p', null, unresolved())
            : h('pre', { tabindex: '0', 'aria-label': `${id}, ${v.label}` }, code(v).split('\n').map((l, i) => h('span', { class: changed[i] ? 'line changed' : 'line' }, l, colors.filter((c) => c.line === i).map((c) => thumb(c.value)), '\n'))),
      ] as (HTMLElement | null)[]).filter((x) => x !== null),
    );
    // Painted here when a version is picked; the list paints itself when it draws.
    if (content.isConnected) paintAll(content);
  };
  const start = (different.length && versions.find((v) => v.id === picked.get(id))) || base;
  const pick = (v: Version) => {
    picked.set(id, v.id);
    show(v);
  };
  let control: HTMLElement | null = null;
  if (different.length && base.alias) {
    const option = (v: Version) => h('option', { value: v.id, selected: v === start }, v.label);
    const same = versions.filter((v) => !differs(v) && v !== base);
    const select = h(
      'select',
      { 'aria-label': `Theme shown for ${id}` },
      option(base),
      h('optgroup', { label: 'Different' }, different.map(option)),
      same.length ? h('optgroup', { label: 'Same as the first theme' }, same.map(option)) : null,
    );
    select.addEventListener('change', () => pick(versions.find((v) => v.id === select.value) ?? base));
    control = select;
  } else if (different.length) {
    const buttons = versions.map((v) =>
      h('button', { type: 'button', role: 'radio', 'aria-checked': String(v === start), class: v === start ? 'on' : undefined, 'data-tip': v.tip }, v.label),
    );
    buttons.forEach((b, i) =>
      b.addEventListener('click', () => {
        buttons.forEach((x) => {
          x.classList.toggle('on', x === b);
          x.setAttribute('aria-checked', String(x === b));
        });
        pick(versions[i]!);
      }),
    );
    control = h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': 'Version shown' }, buttons);
  }
  const label = h('span', null);
  const toggle = h('button', { type: 'button', class: 'cl-toggle with-text code-toggle', onclick: () => setOpen(!opened.has(id)) }, h('span', { class: 'cl-chevron' }, icon('chevron-down')), label);
  let drawn = false;
  const setOpen = (open: boolean) => {
    if (open) opened.add(id);
    else opened.delete(id);
    label.textContent = open ? 'Hide code' : 'Show code';
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', `${label.textContent} of ${id}`);
    content.hidden = !open;
    if (control) control.hidden = !open;
    if (open) {
      // Built when first opened, so a long list doesn't carry every token's code.
      if (!drawn) show(start);
      drawn = true;
      if (content.isConnected) paintAll(content);
    }
  };
  say(start);
  setOpen(opened.has(id));
  return h('tr', { class: 'boxes' }, h('td', { colspan: cols, 'data-slot': `code:${id}` }, h('div', { class: 'token-code' }, h('div', { class: 'version-bar' }, toggle, control, note), content)));
}

function row(t: Token, format: Settings['colorFormat']) {
  const broken = t.resolution === 'broken';
  if (isStructure(t.rawValue, format) || (!broken && isStructure(t.value, format))) {
    const value = broken ? undefined : t.value;
    const same = !t.aliasOf && JSON.stringify(t.rawValue) === JSON.stringify(value);
    const raw: Version = { id: 'value', label: 'Value', tip: TIP.colValue, token: t, value: t.rawValue };
    return tokenRows(t, broken, 2, codeRow(t.id, same ? [raw] : [raw, { id: 'resolved', label: 'Resolved', tip: TIP.colResolved, token: t, value }], 2));
  }
  return tokenRows(
    t,
    broken,
    2,
    h('tr', { class: 'boxes' }, h('td', { class: 'value', 'data-slot': `value:${t.id}` }, alias(t) ?? text(t.rawValue, format)), h('td', { class: 'resolved', 'data-slot': `resolved:${t.id}` }, broken ? unresolved() : text(t.value, format))),
  );
}

/** A token in the all-themes view: its value and resolution in each theme. */
function themedRow(first: Token, themes: ThemeModel[], format: Settings['colorFormat']) {
  const per = themes.map((m) => m.model.tokens.get(first.id));
  const broken = per.some((t) => t?.resolution === 'broken');
  if (per.some((t) => t && t.resolution !== 'broken' && isStructure(t.value, format))) {
    const versions = themes.map((m, i): Version => ({ id: m.theme.id, label: m.theme.name, token: per[i], value: per[i]?.resolution === 'broken' ? undefined : per[i]?.value, alias: true }));
    return tokenRows(first, broken, themes.length, codeRow(first.id, versions, themes.length));
  }
  return tokenRows(
    first,
    broken,
    themes.length,
    h(
      'tr',
      { class: 'boxes' },
      per.map((t, i) => h('td', { class: 'resolved', 'data-slot': `resolved:${first.id}:${i}` }, !t ? missing() : [alias(t), t.aliasOf ? h('br') : null, t.resolution === 'broken' ? unresolved() : text(t.value, format)])),
    ),
  );
}
