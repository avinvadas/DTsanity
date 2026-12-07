import { download, exportAs, fileNameOf, isUnchanged, type ExportFormat } from '../io/export';
import { isConfigFile, isResolverFile, isStudioMetaFile } from '../model/format';
import type { SourceFile } from '../model/types';
import { NO_TOKENS_INSIDE, NOT_A_TOKEN_FILE } from '../io/load';
import { allModels, clearAll, redo, removeFile, store, undo, type AppState, type SetAside } from '../state/app';
import { h, masked, plural, soft, xButton } from './dom';
import { viewControls } from './loader';
import { TIP } from './tips';

const LEGACY_LABEL = { 'tokens-studio': 'Tokens Studio', 'style-dictionary': 'Style Dictionary' } as const;

function formatLabel(f: SourceFile): string {
  if (isResolverFile(f)) return 'DTCG resolver: the files of each theme';
  if (isStudioMetaFile(f)) return 'Tokens Studio project metadata';
  if (isConfigFile(f)) return 'DTsanity configuration: its settings are in What to check';
  if (f.format === 'dtcg') return 'DTCG';
  if (f.format === 'unknown') return 'No tokens found';
  const kind = f.legacyKind ? LEGACY_LABEL[f.legacyKind] : 'Legacy format';
  return f.converted ? `${kind}, converted to DTCG` : `${kind} (not read)`;
}

export class TTFiles extends HTMLElement {
  private unsub?: () => void;
  private reload?: ReturnType<typeof viewControls>;
  /** What couldn't be converted back on the last legacy export, per file. */
  private exportNotes = new Map<string, string[]>();

  private save(f: SourceFile, format: ExportFormat) {
    const { text, notes } = exportAs(f, format);
    download(fileNameOf(f), text);
    if (notes.length) this.exportNotes.set(f.id, notes);
    else this.exportNotes.delete(f.id);
    this.render(store.get());
  }

  connectedCallback() {
    // The Files header is static markup; it gets the same global controls as every other view.
    const row = document.getElementById('files-h')?.closest('.vh-row');
    if (row && !row.querySelector('.vh-actions')) {
      this.reload = viewControls();
      row.append(h('div', { class: 'vh-actions loaded-only' }, this.reload.el));
    }
    this.unsub = store.select(
      (s): Pick<AppState, 'files' | 'model' | 'themeModels' | 'past' | 'future' | 'setAside'> => s,
      (s) => this.render(s),
      (a, b) => a.files === b.files && a.themeModels === b.themeModels && a.past === b.past && a.future === b.future && a.setAside === b.setAside,
    );
  }

  disconnectedCallback() {
    this.reload?.unsub();
    this.unsub?.();
  }

  private render(state: Pick<AppState, 'files' | 'model' | 'themeModels' | 'past' | 'future' | 'setAside'>) {
    const { files, past, future } = state;
    // The Files header's summary line, like every view's.
    const summary = document.getElementById('files-summary');
    if (summary) summary.textContent = files.length ? 'Add, reload or remove token files' : '';
    if (!files.length) {
      this.replaceChildren();
      return;
    }
    // A file read by several themes has the same tokens in each; count it once.
    const counts = new Map<string, number>();
    for (const model of allModels(state as AppState)) {
      const per = new Map<string, number>();
      for (const t of model.tokens.values()) if (!t.extendedFrom) per.set(t.fileId, (per.get(t.fileId) ?? 0) + 1);
      for (const [id, n] of per) counts.set(id, Math.max(counts.get(id) ?? 0, n));
    }

    const rows = files.map((f) => {
      const same = isUnchanged(f);
      const kind = f.legacyKind ? LEGACY_LABEL[f.legacyKind] : '';
      const notes = this.exportNotes.get(f.id);
      return h(
        'li',
        { class: 'file' },
        // The status leads the row in a column of its own, so it scans down the list and the names stay aligned; actions end the row.
        h(
          'span',
          {
            class: `badge ${same ? 'ok' : 'changed'}`,
            'data-tip': same ? (f.converted ? TIP.unchangedConverted : TIP.unchanged) : TIP.edited,
          },
          same ? 'Unchanged' : 'Edited',
        ),
        h(
          'div',
          { class: 'file-about' },
          masked(h('span', { class: 'file-name' }, soft(f.name))),
          h('span', { class: 'meta', 'data-tip': TIP.fileMeta }, `${formatLabel(f)} · ${plural(counts.get(f.id) ?? 0, 'token')}${f.origin === 'url' ? ' · from URL' : ''}`),
        ),
        h(
          'div',
          { class: 'file-actions' },
          f.converted
            ? [
                h('button', { class: 'ghost', 'data-tip': TIP.downloadDtcg, onclick: () => this.save(f, 'dtcg') }, 'Save copy as DTCG'),
                h('button', { class: 'ghost', 'data-tip': TIP.downloadLegacy, onclick: () => this.save(f, 'original') }, `Save copy as ${kind}`),
              ]
            : h('button', { class: 'ghost', 'data-tip': TIP.download, onclick: () => this.save(f, 'dtcg') }, 'Save copy'),
          xButton('Remove file', () => removeFile(f.id), TIP.remove, 'file-remove'),
        ),
        notes
          ? masked(
              h(
                'div',
                { class: 'export-notes' },
                h('strong', null, `${plural(notes.length, 'value')} couldn't be converted back to ${kind}:`),
                h('ul', null, notes.map((n) => h('li', null, n))),
              ),
            )
          : null,
      );
    });

    const lastUndo = past.at(-1)?.label;
    const nextRedo = future[0]?.label;
    this.replaceChildren(
      h('h3', { class: 'section-title' }, `${plural(files.length, 'file')} loaded`),
      h('ul', { class: 'file-list with-status' }, rows),
      h(
        'div',
        { class: 'toolbar' },
        // Masked: the undo/redo labels can name tokens and palettes.
        masked(h('button', { disabled: !lastUndo, onclick: undo, 'data-tip': lastUndo ? `Undo: ${lastUndo}` : TIP.undoNone }, 'Undo')),
        masked(h('button', { disabled: !nextRedo, onclick: redo, 'data-tip': nextRedo ? `Redo: ${nextRedo}` : TIP.redoNone }, 'Redo')),
        h('span', { class: 'spacer' }),
        files.length > 1 ? h('button', { 'data-tip': TIP.downloadAll, onclick: () => files.forEach((f) => download(fileNameOf(f), exportAs(f).text)) }, 'Save all copies (DTCG)') : null,
        h('button', { class: 'ghost danger', 'data-tip': TIP.clearAll, onclick: clearAll }, 'Clear all'),
      ),
      setAsideSection(state.setAside) ?? '',
    );
  }
}

/** Why a file was set aside, in the Files list. */
const WHY: Record<string, string> = { [NOT_A_TOKEN_FILE]: 'Not a token file', [NO_TOKENS_INSIDE]: 'JSON with no design tokens in it' };

/** Beneath the files loaded: the files set aside unread, and why. Not checked, and not counted. */
function setAsideSection(list: SetAside[]): HTMLElement | null {
  if (!list.length) return null;
  return h(
    'section',
    { class: 'set-aside-files' },
    h('h3', { class: 'section-title' }, `${plural(list.length, 'file')} set aside`),
    h('p', { class: 'meta' }, 'These weren’t read as token files, so they aren’t checked or counted.'),
    h(
      'ul',
      { class: 'file-list' },
      list.map((x) => h('li', { class: 'file' }, masked(h('span', { class: 'file-name' }, x.name)), h('span', { class: 'meta' }, WHY[x.why] ?? x.why))),
    ),
  );
}
