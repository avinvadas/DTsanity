import { isMetaFile } from '../model/format';
import type { ContrastLevel } from '../semantic/pairs';
import { targetLabel } from '../contrast/levels';
import type { Settings } from '../model/types';
import type { Theme, ThemeSource } from '../themes/detect';
import {
  addTheme,
  removeTheme,
  renameTheme,
  resetThemes,
  setThemeContrast,
  setThemeFile,
  store,
  type AppState,
} from '../state/app';
import { h, masked, plural, soft, viewHead, xButton } from './dom';
import { viewControls } from './loader';
import { TIP } from './tips';
import { diagnosisFor } from './blocked';

const SOURCE: Record<ThemeSource, string> = {
  resolver: 'Read from the DTCG resolver file: each theme reads its files in the resolver’s order, later files overriding earlier ones.',
  'tokens-studio': 'Read from the Tokens Studio themes in your files.',
  'file-names': 'Detected from file names. Files without a theme word are shared by every theme.',
  'same-tokens': 'Detected from files that define the same tokens: each is one version of the set. Other files are shared by every theme.',
  modes: 'Read from per-mode values in “$extensions”.',
  manual: 'Set up by you.',
};

type View = Pick<AppState, 'files' | 'themes' | 'themesCustomized' | 'activeTheme' | 'themeModels' | 'settings'>;

/** Themes: a switcher for the active theme and a files × themes matrix to edit what each theme reads. */
export class TTThemes extends HTMLElement {
  private unsub?: () => void;
  private reload = viewControls();

  connectedCallback() {
    this.unsub = store.select(
      (s): View => s,
      (v) => this.render(v),
      (a, b) => a.files === b.files && a.themes === b.themes && a.activeTheme === b.activeTheme && a.themeModels === b.themeModels && a.settings.contrastLevel === b.settings.contrastLevel && a.settings.contrast === b.settings.contrast,
    );
  }

  disconnectedCallback() {
    this.unsub?.();
    this.reload.unsub();
  }

  private render(v: View) {
    const files = v.files.filter((f) => !isMetaFile(f));
    // Why there are no themes, or files whose themes can't be read, and where that is handled.
    const diag = diagnosisFor('themes', v.themes.length, 'No themes to show');
    if (diag.empty) {
      this.replaceChildren(viewHead('Themes', { actions: this.reload.el }), diag.empty);
      return;
    }
    if (v.themes.length === 0) {
      // Say why there's no switcher, rather than hiding the panel.
      this.replaceChildren(
        viewHead('Themes', { actions: this.reload.el }),
        diag.line ?? '',
        h(
          'p',
          { class: 'meta' },
          files.length < 2 ? 'No themes found: this file describes a single theme. ' : 'No themes found: all files are read together as one set. ',
          'Themes come from Tokens Studio “$themes”, file names such as semantic.light.json, or per-mode values in “$extensions”.',
        ),
        h(
          'div',
          null,
          files.length >= 2
            ? [
                h('p', { class: 'meta' }, 'If some files are alternatives, add themes to check each one on its own.'),
                h('button', { type: 'button', onclick: addTheme }, 'Add themes'),
              ]
            : null,
        ),
      );
      return;
    }

    const source = v.themesCustomized ? 'manual' : v.themes[0]!.source;
    const counts = new Map(v.themeModels.map((m) => [m.theme.id, m.model.issues.filter((i) => i.severity === 'error').length]));

    this.replaceChildren(
      viewHead('Themes', { summary: plural(v.themes.length, 'theme'), actions: this.reload.el }),
      diag.line ?? '',
      h(
        'p',
        { class: 'meta' },
        SOURCE[source],
        v.themesCustomized ? h('button', { type: 'button', class: 'link', onclick: resetThemes }, ' Detect again') : null,
      ),
      masked(
        h(
          'div',
          { class: 'table-wrap' },
          h(
            'table',
            { class: 'theme-matrix' },
            h(
              'thead',
              null,
              h(
                'tr',
                null,
                v.themes.map((t) => {
                  // Long names (a combination of Tokens Studio themes) stay narrow; the full name is on hover.
                  const name = h('input', { type: 'text', value: t.name, title: t.name, 'aria-label': 'Theme name', size: Math.min(28, Math.max(6, t.name.length)) });
                  name.addEventListener('change', () => renameTheme(t.id, name.value));
                  return h(
                    'th',
                    null,
                    h(
                      'div',
                      { class: 'theme-name' },
                      name,
                      xButton('Remove theme', () => removeTheme(t.id), TIP.removeTheme),
                    ),
                    t.group ? h('small', { class: 'theme-group' }, t.group) : null,
                    // The other themes it is checked with, one per group (the all-first one names them all already).
                    t.combo && t.group ? h('small', { class: 'theme-combo', 'data-tip': TIP.themeCombo }, `with ${t.combo.filter((c) => c.group !== t.group).map((c) => c.name).join(' · ')}`) : null,
                    t.scope.mode !== undefined ? h('small', { 'data-tip': TIP.themeMode }, `mode “${t.scope.mode}”`) : null,
                    contrastPick(t, v.settings),
                  );
                }),
              ),
            ),
            // Each file is its own group of rows: its name across the table, then its boxes, so a long path never narrows the themes.
            files.map((f) =>
              h(
                'tbody',
                null,
                h('tr', { class: 'file-row' }, h('th', { colspan: v.themes.length, scope: 'rowgroup', class: 'file-name' }, h('span', null, soft(f.name)))),
                h(
                  'tr',
                  { class: 'boxes' },
                  v.themes.map((t) => {
                    const box = h('input', { type: 'checkbox', checked: t.fileIds.includes(f.id), 'aria-label': `Read ${f.name} in ${t.name}`, 'data-tip': TIP.themeFile });
                    box.addEventListener('change', () => setThemeFile(t.id, f.id, box.checked));
                    const sets = t.scope.sets?.[f.id];
                    return h('td', null, box, sets ? h('small', { 'data-tip': TIP.themeSets }, ` sets: ${sets.join(', ') || 'none'}`) : null);
                  }),
                ),
              ),
            ),
            h(
              'tfoot',
              null,
              h('tr', { class: 'file-row' }, h('th', { colspan: v.themes.length, scope: 'rowgroup', class: 'file-name', 'data-tip': TIP.themeErrors }, h('span', null, 'Errors'))),
              h(
                'tr',
                { class: 'boxes' },
                v.themes.map((t) => h('td', { class: counts.get(t.id) ? 'bad' : 'good', 'data-tip': TIP.themeErrors }, String(counts.get(t.id) ?? 0))),
              ),
            ),
          ),
        ),
      ),
      h('button', { type: 'button', class: 'add-theme', onclick: addTheme }, 'Add theme'),
    );
  }
}

/**
 * How much contrast a theme's pairs must have: the project's level, or enhanced for a high-contrast theme.
 * A theme can raise the project's level, never lower it: with the project at enhanced, every theme is.
 */
function contrastPick(t: Theme, settings: Settings): HTMLElement {
  const target = settings.contrast[0] ?? 'wcag';
  const all = settings.contrastLevel === 'enhanced';
  const select = h(
    'select',
    { class: 'theme-contrast', 'aria-label': `Contrast required in ${t.name}`, 'data-tip': all ? TIP.themeContrastAll : TIP.themeContrast, disabled: all },
    h('option', { value: 'standard', selected: !all && t.contrast !== 'enhanced' }, targetLabel(target, 'standard')),
    h('option', { value: 'enhanced', selected: all || t.contrast === 'enhanced' }, `${targetLabel(target, 'enhanced')}${all ? ', all themes' : ''}`),
  );
  select.addEventListener('change', () => setThemeContrast(t.id, select.value as ContrastLevel));
  return select;
}
