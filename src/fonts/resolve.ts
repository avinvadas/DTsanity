import { LIBRARY } from './library';

/**
 * Which typeface of a font stack a sample is shown in. The stack is read as
 * a browser reads it: the first family that can be used wins. A family can be
 * used when the browser has it, or, once the person agreed, from the online
 * library. Everything else is left to the stack's own fallbacks.
 */

/** Where the online typefaces come from, when the person asks for them. */
export const FONT_HOST = 'https://fonts.bunny.net';

/** Families that are a kind of typeface or the system's own, and so are always there. */
export const ALWAYS = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'ui-serif', 'ui-sans-serif', 'ui-monospace', 'ui-rounded', 'math', 'emoji', 'fangsong', '-apple-system', 'blinkmacsystemfont']);

let library: Map<string, { name: string; weights: number[]; kind: 'serif' | 'monospace' | undefined }> | undefined;
/** The library's entry for a family, by name in any case. */
export function inLibrary(family: string) {
  library ??= new Map(
    LIBRARY.split('|').map((l) => {
      const [name, weights] = l.split(':') as [string, string];
      return [name.toLowerCase(), { name, weights: [...weights.replace(/\D/g, '')].map((w) => Number(w) * 100), kind: weights.endsWith('s') ? 'serif' : weights.endsWith('m') ? 'monospace' : undefined }];
    }),
  );
  return library.get(family.trim().toLowerCase());
}

/** The weight the library has that is closest to the one asked for. */
export const closestWeight = (weights: readonly number[], wanted: number) => [...weights].sort((a, b) => Math.abs(a - wanted) - Math.abs(b - wanted) || b - a)[0]!;

/** The address of one weight, Latin letters, upright. */
export const fontUrl = (name: string, weight: number) => {
  const slug = name.toLowerCase().replace(/\s+/g, '-');
  return `${FONT_HOST}/${slug}/files/${slug}-latin-${weight}-normal.woff2`;
};

export interface Shown {
  /** The stack's first family: the one the tokens ask for. */
  wanted: string;
  /** The family the samples are shown in; undefined when the stack runs out, and the browser picks. */
  shown?: string;
  /** The first family before that one that the online library has. */
  online?: string;
}

/** Reads a stack: what is shown now, and what the library could add. `has` says whether the browser has a family. */
export function resolveStack(stack: readonly string[], has: (family: string) => boolean): Shown | undefined {
  const [wanted] = stack;
  if (wanted === undefined) return undefined;
  let online: string | undefined;
  for (const f of stack) {
    if (ALWAYS.has(f.toLowerCase()) || has(f)) return { wanted, shown: f, ...(online ? { online } : {}) };
    if (!online && inLibrary(f)) online = f;
  }
  return { wanted, ...(online ? { online } : {}) };
}

const SERIFS = /georgia|times|garamond|charter|palatino|baskerville|didot|bodoni|caslon|cambria|\bserif\b/i;
const MONOS = /\bmono|\bcode\b|courier|consolas|menlo|monaco/i;

/**
 * The stack a sample is drawn with, everywhere on the page: as the tokens
 * write it, closed with a kind of typeface when they name none. Without one a
 * browser falls back to its own default, mostly a serif, whatever was asked.
 */
export function sampleStack(families: readonly string[]): string[] {
  if (!families.length || families.some((f) => ALWAYS.has(f.toLowerCase()))) return [...families];
  const name = families[0]!;
  const kind = inLibrary(name)?.kind ?? (MONOS.test(name) ? 'monospace' : SERIFS.test(name) && !/sans/i.test(name) ? 'serif' : 'sans-serif');
  return [...families, kind];
}
