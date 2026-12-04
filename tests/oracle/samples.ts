import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isLoadError, parseSource } from '../../src/io/load';
import { LEGACY_EXT, VALUE_EXTRAS } from '../../src/legacy/types';
import { DEFAULT_SETTINGS } from '../../src/model/defaults';
import type { Issue, Model, Settings, SourceFile } from '../../src/model/types';
import { allModels, type AppState } from '../../src/state/app';
import { mergeModels } from '../../src/themes/merge';
import { meaning, type Meaning } from './meaning';

/** The real-world token sets in samples/, and what the slow suites need to read them. */

export const SAMPLES = fileURLToPath(new URL('../../samples/', import.meta.url));

export const SETS = readdirSync(SAMPLES)
  .filter((d) => statSync(join(SAMPLES, d)).isDirectory())
  .sort();

function jsonFiles(dir: string): string[] {
  return readdirSync(dir)
    .sort()
    .flatMap((name) => {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) return jsonFiles(p);
      return name.match(/\.json[5c]?$/) ? [p] : [];
    });
}

/** A set's files as name and text, in a stable order. */
export function setTexts(set: string): { name: string; text: string }[] {
  const dir = join(SAMPLES, set);
  return jsonFiles(dir).map((p) => ({ name: relative(dir, p), text: readFileSync(p, 'utf8') }));
}

export const SETTINGS: Settings = { ...DEFAULT_SETTINGS, acceptLegacy: true };

/** Parse texts as loaded files. */
export function parse(texts: { name: string; text: string }[], settings: Settings = SETTINGS): SourceFile[] {
  return texts.map(({ name, text }) => {
    const r = parseSource({ name, text, origin: 'file' }, settings);
    if (isLoadError(r)) throw new Error(`${name}: ${r.message} (${r.line}:${r.col})`);
    return r;
  });
}

/** Issues across every theme, as the Issues view, the cards and the findings report see them. */
export const issuesOf = (s: AppState): Issue[] => (s.themeModels.length ? mergeModels(s.themeModels) : s.model).issues;

/** A key for an issue that survives re-analysis: rule, file, place. */
export const issueKey = (i: Issue) => [i.code, i.fileId ?? '', i.target ?? '', (i.keyPath ?? []).join('.')].join(' | ');

export interface TokenView {
  type?: string;
  ok: boolean;
  /** The resolved value, as written after resolution. */
  value: unknown;
}

/** Every token in every theme model: model index → token id → type, resolution and value. */
export function tokensOf(s: AppState): Map<string, TokenView>[] {
  return allModels(s).map((m: Model) => {
    const out = new Map<string, TokenView>();
    for (const t of m.tokens.values()) out.set(t.id, { type: t.type, ok: t.resolution === 'ok', value: withKept(m, t.value, t.extensions) });
    return out;
  });
}

/**
 * The value with the properties a fix kept under “$extensions” (those DTCG has no place for, such as a
 * Tokens Studio typography's textDecoration) read back in, a kept reference resolved as the value's own were.
 */
function withKept(m: Model, value: unknown, extensions: Record<string, unknown> | undefined): unknown {
  const legacy = extensions?.[LEGACY_EXT];
  const kept = legacy && typeof legacy === 'object' ? (legacy as Record<string, unknown>)[VALUE_EXTRAS] : undefined;
  if (!kept || typeof kept !== 'object' || !value || typeof value !== 'object' || Array.isArray(value)) return value;
  const read = (v: unknown) => {
    const ref = typeof v === 'string' ? /^\{([^{}]+)\}$/.exec(v)?.[1] : undefined;
    return ref && m.tokens.has(ref) ? m.tokens.get(ref)!.value : v;
  };
  return { ...Object.fromEntries(Object.entries(kept).map(([k, v]) => [k, read(v)])), ...value };
}

/** A token's meaning, read with `type` (the type after fixes, which may name it better than before). */
export const meaningOf = (type: string | undefined, v: TokenView): Meaning => meaning(type ?? v.type, v.value);

/**
 * A token's value before and after a correction, read alike: each by its own type, and the
 * value before by the type after when its own isn't understood (none, or a legacy type such
 * as `font-size`), so a value only written in the standard format reads as unchanged.
 */
export function meaningsOf(v: TokenView, w: TokenView): [Meaning, Meaning] {
  const after = meaningOf(w.type ?? v.type, w);
  const before = meaningOf(v.type ?? w.type, v);
  return [before.kind === 'raw' && w.type ? meaningOf(w.type, v) : before, after];
}
