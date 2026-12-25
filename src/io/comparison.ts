import type { Settings } from '../model/types';

/**
 * Two versions of a token set, written into a copy of the page by
 * `dtsanity compare`: the page then starts on their comparison. The data sits
 * in the page itself, so opening it reads and sends nothing. The command serves
 * it on this computer, so that one tab can show one comparison after the other
 * (src/cli/line.ts); with `--review`, the page also hands the person's version
 * back to it (src/cli/review.ts).
 */
export interface ComparisonData {
  /** What the original is, in words: "commit a93db1d". */
  label: string;
  before: { name: string; text: string }[];
  after: { name: string; text: string }[];
  settings: Settings;
  /** Set when the command waits for the person's version (`--review`): what they had done so far, if it was cut off. */
  review?: { draft: Draft };
  /** Set when the command serves the page, not in a page saved as a file. */
  line?: PageLine;
}

/** What the page needs to stay in touch with the command: which comparison it shows, and what tells DTsanity from anything else that answers. */
export interface PageLine {
  run: string;
  secret: string;
}

/** The files the person has edited so far, as `exportText` gives them. */
export type Draft = { name: string; text: string }[];

/** What the page sends when the review is handed back: the edited files, in the format they came in, and what that format couldn't hold. */
export interface HandedBack {
  files: { name: string; text: string }[];
  notes: string[];
}

/** Where the page holds a comparison's place (index.html). */
export const COMPARISON_PLACE = '<!-- tt:comparison -->';
export const COMPARISON_ID = 'tt-comparison';

/** The page with a comparison in it. */
export function pageWith(page: string, data: ComparisonData): string {
  if (!page.includes(COMPARISON_PLACE)) throw new Error('This copy of the page has no place for a comparison.');
  // No "<" in it, so nothing in a token file can end the script or start a tag.
  const json = JSON.stringify(data).replaceAll('<', '\\u003c');
  return page.replace(COMPARISON_PLACE, () => `<script type="application/json" id="${COMPARISON_ID}">${json}</script>`);
}

/** Line endings aside, as git may change them on their way to the disk. */
export const sameText = (a: string, b: string) => a === b || a.replaceAll('\r\n', '\n') === b.replaceAll('\r\n', '\n');
