import { deleteIn, entry, getIn, parseJson, renameIn, serialize, setIn, toJS, type JDoc, type JNode, type JPath } from '../json/cst';
import { dtcgToLegacy, legacyToDtcg } from '../legacy/convert';
import type { SourceFile } from '../model/types';
import type { AppState } from '../state/app';
import { changesMarkdown } from './changes';
import { zip } from './zip';

export type ExportFormat = 'dtcg' | 'original';

export const exportText = (f: SourceFile): string => serialize(f.doc);

/**
 * Text to download. Converted legacy files export as DTCG by default, or back
 * in their original format, where only what was edited is written anew; `notes` lists what couldn't be converted back.
 */
/** The name a source downloads under: its own, or for pasted code a file name made from it (“Pasted code 2” → pasted-code-2.json). */
export function fileNameOf(f: Pick<SourceFile, 'name' | 'origin'>): string {
  return f.origin === 'paste' ? `${f.name.toLowerCase().replace(/\s+/g, '-')}.json` : f.name;
}

export function exportAs(f: SourceFile, format: ExportFormat = 'dtcg'): { text: string; notes: string[] } {
  if (format === 'original' && f.converted && f.legacyKind) {
    if (isUnchanged(f)) return { text: f.text, notes: [] };
    const { doc, notes } = inOriginalFormat(f);
    return { text: serialize(onlyEdits(f, doc) ?? doc), notes };
  }
  return { text: exportText(f), notes: [] };
}

/** A converted file written back whole in its original format, in one style: every value is written anew. */
export function inOriginalFormat(f: SourceFile, from: JDoc = f.doc): { doc: JDoc; notes: string[] } {
  // A Style Dictionary file writes references as "{a.b.value}" only if it did so when loaded (Spectrum writes "{a.b}").
  const suffix = f.legacyKind === 'style-dictionary' && (/\{[^{}]+\.value\}/.test(f.text) || !/\{[^{}]+\}/.test(f.text));
  return dtcgToLegacy(from, f.legacyKind!, suffix);
}

const read = (f: SourceFile, text: string): JDoc => parseJson(text, { json5: f.syntax === 'json5' }).doc;

/** The same JSON, whatever the order of its keys. */
const canonical = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(canonical) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, canonical(x)])) : v;
const same = (a: unknown, b: unknown) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));

/** A color given as a hex, spelled the way the value it takes the place of was: in capitals, or as `rgb(…)`. */
function spelledLike(was: JNode | undefined, value: unknown): unknown {
  if (was?.kind !== 'string' || typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value)) return value;
  if (/^#[0-9A-F]+$/.test(was.value) && /[A-F]/.test(was.value)) return value.toUpperCase();
  if (!/^rgba?\(\s*\d+\s*,/i.test(was.value)) return value;
  return `rgb(${[1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16)).join(/,\s/.test(was.value) ? ', ' : ',')})`;
}

/**
 * The loaded file with only the edits made to it: every line nobody touched stays as it was written, down to how
 * a color is spelled. The edits are what sets the file as converted when loaded apart from how it is now, both
 * written back the same way. Undefined where the result would not read as the edited file does.
 */
function onlyEdits(f: SourceFile, edited: JDoc): JDoc | undefined {
  try {
    const loaded = inOriginalFormat(f, read(f, f.baseText)).doc;
    let out = read(f, f.text);
    const walk = (was: JNode, now: JNode, path: JPath) => {
      if (was.kind !== 'object' || now.kind !== 'object') {
        if (!same(toJS(was), toJS(now))) out = setIn(out, path, spelledLike(getIn(out.root, path), toJS(now)));
        return;
      }
      const gone = was.entries.filter((e) => !entry(now, e.key));
      const added = now.entries.filter((e) => !entry(was, e.key));
      for (const e of gone) {
        // A key in the same place with the same content was renamed.
        const i = was.entries.indexOf(e);
        const to = added.find((x) => now.entries.indexOf(x) === i && same(toJS(x.value), toJS(e.value)));
        if (to) added.splice(added.indexOf(to), 1);
        if (getIn(out.root, [...path, e.key])) out = to ? renameIn(out, [...path, e.key], to.key) : deleteIn(out, [...path, e.key]);
      }
      for (const e of added) out = setIn(out, [...path, e.key], toJS(e.value));
      for (const e of now.entries) {
        const before = entry(was, e.key);
        if (before) walk(before.value, e.value, [...path, e.key]);
      }
    };
    walk(loaded.root, edited.root, []);
    const reads = (doc: JDoc) => toJS(inOriginalFormat(f, legacyToDtcg(doc).doc).doc.root);
    return same(reads(out), reads(edited)) ? out : undefined;
  } catch {
    return undefined;
  }
}

/** True when the file has no edits: exporting gives back what was loaded (or its DTCG conversion). */
export const isUnchanged = (f: SourceFile): boolean => exportText(f) === f.baseText;

/** Save text (JSON by default) or bytes as a file. The Blob never leaves the browser. */
export function download(name: string, data: string | Uint8Array, type = 'application/json') {
  const blob = new Blob([data as BlobPart], { type });
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  a.style.display = 'none';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}

/** The folder a fixed set downloads into, and the zip's name. */
export const FIXED_FOLDER = 'tokens-fixed';

/**
 * The whole loaded set with its changes, as one zip holding one folder:
 * every file under its own name and in its own format (converted legacy
 * files go back to Tokens Studio or Style Dictionary), plus CHANGES.md.
 */
export function fixedSet(s: Pick<AppState, 'files' | 'past'>, now = new Date(), open: readonly string[] = []): Uint8Array {
  const notes = new Map<string, string[]>();
  const files = s.files.map((f) => {
    const out = exportAs(f, f.converted ? 'original' : 'dtcg');
    notes.set(fileNameOf(f), out.notes);
    return { path: `${FIXED_FOLDER}/${fileNameOf(f)}`, text: out.text };
  });
  return zip([...files, { path: `${FIXED_FOLDER}/CHANGES.md`, text: changesMarkdown(s, notes, now, open) }], now);
}
