import type { EndId, PaletteContrast, ParityRow } from '../contrast/analyze';
import { endCandidates } from '../contrast/ends';
import { TARGET_CHOICES, TARGETS, type ContrastTarget, type Strictness } from '../contrast/levels';
import type { Settings } from '../model/types';
import type { Palette, PaletteSet } from '../palette/detect';
import { setContrastEnd, updateSettings } from '../state/app';
import type { ContrastView } from '../state/contrast';
import { displayGamut } from './canvas';
import { collapsible } from './collapsible';
import { h, masked } from './dom';
import { TIP } from './tips';
import { tokenField } from './token-field';

/** UI pieces for contrast: target toggles, end pickers, step distance, parity. */

const END_LABEL: Record<EndId, string> = { light: 'Light end', dark: 'Dark end' };

/** The value of a contrast choice in the dropdown: its method and level, e.g. "wcag:enhanced". */
export const choiceValue = (s: Pick<Settings, 'contrast' | 'contrastLevel'>) => `${s.contrast[0] ?? 'wcag'}:${s.contrastLevel}`;

/** The compliance target and the level every theme must meet: one choice, grouped by method. */
export function targetSelect(settings: Settings, id: string) {
  const current = choiceValue(settings);
  const select = h(
    'select',
    { id, 'data-tip': TIP.targets[current] },
    TARGETS.map((t) =>
      h(
        'optgroup',
        { label: t.label },
        TARGET_CHOICES.filter((c) => c.target === t.id).map((c) => h('option', { value: `${c.target}:${c.level}`, selected: `${c.target}:${c.level}` === current }, c.label)),
      ),
    ),
  );
  select.addEventListener('change', () => {
    const [target, level] = select.value.split(':') as [ContrastTarget, Strictness];
    updateSettings({ contrast: [target], contrastLevel: level });
  });
  return select;
}

export function contrastControls(settings: Settings, set: PaletteSet, view: ContrastView) {
  const groups = endCandidates(set);
  // Each end is a neutral token, picked by name; only its lightness is used.
  // Tokens that would not stay on their side of the other end are disabled,
  // since every row between them would be empty.
  const picker = (end: EndId) => {
    const current = view.ends[end];
    const other = view.ends[end === 'light' ? 'dark' : 'light'].info.oklch.l;
    const ok = (l: number) => (end === 'light' ? l > other : l < other);
    const pct = (l: number) => `L ${+(l * 100).toFixed(1)}`;
    // Picked by step alone (the group names the palette), so the picker stays short.
    const step = groups.flatMap((g) => g.tokens).find((t) => t.id === current.name)?.step;
    return h(
      'span',
      { class: 'end-picker', 'data-slot': `end:${end}` },
      h('span', { class: 'end-label', 'data-tip': TIP.endPicker }, `${END_LABEL[end]}:`),
      tokenField({
        label: END_LABEL[end],
        // A token picked as the end leads with the token icon; plain white or black is not a token.
        ...(step !== undefined ? { value: current.name } : {}),
        gamut: displayGamut(settings.gamut),
        groups: groups.map((g) => ({
          label: g.label,
          options: g.tokens.map((t) => ({ value: t.id, label: t.step, title: t.id, meta: pct(t.l), info: t.info, disabled: !ok(t.l) && t.id !== current.name })),
        })),
        shown: { label: step ?? `${current.name} (no neutral tokens)`, info: current.info },
        onPick: (id) => setContrastEnd(end, id),
      }),
    );
  };
  // The two pickers on one line, then what they do as a paragraph. No frame.
  // Shown only with contrast targets on (the caller checks).
  return h(
    'div',
    { class: 'contrast-controls' },
    h('div', { class: 'end-pickers' }, picker('light'), picker('dark')),
    h(
      'p',
      { class: 'contrast-note' },
      'Contrast is measured against the light and dark ends, and only their lightness is used.',
    ),
  );
}

/** The step-distance rule for one palette. Where each step passes is shown in the rails. */
export function paletteContrast(p: Palette, r: PaletteContrast | undefined, view: ContrastView) {
  if (!r || !view.levels.length) return null;

  const distances = r.distances.map((d) =>
    h(
      'li',
      null,
      h('b', null, d.level.label),
      ': ',
      d.distance !== undefined
        ? `any two steps ${d.distance} apart pass (e.g. ${d.example![0]} and ${d.example![1]}).`
        : 'no fixed distance works for every pair in this scale.',
    ),
  );

  return masked(
    h(
      'div',
      { class: 'palette-contrast' },
      collapsible({
        key: `distance:${p.id}`,
        class: 'distance',
        tip: TIP.stepDistance,
        summary: 'Step distance within this scale',
        content: () => [
        h('ul', null, distances),
        h(
          'div',
          { class: 'table-wrap' },
          h(
            'table',
            { class: 'nearest' },
            h('thead', null, h('tr', null, h('th', null, 'Step'), view.levels.map((l) => h('th', { 'data-tip': TIP.nearest }, `Nearest ${l.short}`)))),
            h(
              'tbody',
              null,
              p.swatches.map((s) =>
                h('tr', null, h('td', null, s.step), r.distances.map((d) => h('td', null, d.nearest[s.step] ?? '–'))),
              ),
            ),
          ),
        ),
        ],
      }),
    ),
  );
}

/** Where palettes with shared step names start passing, and which ones differ. */
export function parityPanel(view: ContrastView, palettes: Palette[]) {
  if (!view.levels.length) return null;
  const numeric = palettes.filter((p) => p.included && p.order === 'numeric');
  if (numeric.length < 2) return null;
  const names = new Map(palettes.map((p) => [p.id, p.name]));
  // Levels with the same outcome on the same end are one finding: "Lc 75, 60, 45 and 30".
  const groups = new Map<string, { rows: ParityRow[] }>();
  for (const row of view.parity) {
    const key = [row.end, row.majority ?? '', row.agree, ...row.outliers.map((o) => `${o.id}=${o.from ?? ''}`)].join('|');
    const g = groups.get(key) ?? { rows: [] };
    g.rows.push(row);
    groups.set(key, g);
  }
  return h(
    'section',
    { class: 'parity', 'data-slot': 'parity' },
    h('h3', null, 'Contrast parity across palettes'),
    h('p', { class: 'meta' }, 'Palettes that share step names should pass at the same step, so a role can switch palettes (danger.600 for info.600) safely.'),
    groups.size === 0
      ? h('p', { class: 'ok' }, `All ${numeric.length} numbered palettes start passing at the same steps.`)
      : masked(h('ul', { class: 'parity-list' }, [...groups.values()].map(({ rows }) => parityRow(view, rows, names)))),
  );
}

/** One parity finding: the end and levels, how many palettes agree, the ones that differ (each a link to its palette), and what "never" means. */
function parityRow(view: ContrastView, rows: ParityRow[], names: Map<string, string>) {
  const { end, majority, agree, total, outliers } = rows[0]!;
  const endName = view.ends[end].name;
  const levels = rows.map((r) => r.level.short);
  const levelText = levels.length === 1 ? levels[0]! : `${levels.slice(0, -1).join(', ')} and ${levels.at(-1)}`;
  const which = END_LABEL[end].toLowerCase();
  const never = majority === undefined;
  return h(
    'li',
    { class: 'parity-row warning' },
    h('p', { class: 'parity-head' }, h('b', null, `On ${endName}`), ` (${which}) · ${levelText}`),
    h('p', { class: 'parity-sum' }, never ? `${agree} of ${total} palettes never pass.` : `${agree} of ${total} palettes start passing at step ${majority}.`),
    h(
      'ul',
      { class: 'parity-outliers', 'aria-label': 'Palettes that differ' },
      outliers.map((o) =>
        h(
          'li',
          null,
          h('button', { type: 'button', class: 'link parity-link', 'data-tip': 'Go to this palette', onclick: () => goToPalette(o.id) }, names.get(o.id) ?? o.id),
          h('span', { class: 'parity-from' }, o.from ? `from step ${o.from}` : 'never passes'),
        ),
      ),
    ),
    never
      ? h(
          'p',
          { class: 'parity-note' },
          `No step in the other ${agree} palettes reaches ${levelText} on ${endName}. `,
          `If your pages don’t use ${endName} as a background, pick another ${which} above. `,
          `If they do, these palettes have no step ${end === 'dark' ? 'light' : 'dark'} enough for it: ${outliers.some((o) => o.from) ? 'the palettes that pass show how far their scale has to reach.' : 'their scales would need to reach further from it.'}`,
        )
      : null,
  );
}

/** Scrolls to a palette's row in the base tier, and marks it for a moment. */
function goToPalette(id: string) {
  const row = document.querySelector<HTMLElement>(`[data-palette="${CSS.escape(id)}"]`);
  if (!row) return;
  row.scrollIntoView({ behavior: 'smooth', block: 'center' });
  row.classList.remove('flash');
  void row.offsetWidth;
  row.classList.add('flash');
}
