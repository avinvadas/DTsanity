// A finding's lasting name, for the maturity record (scripts/corpus.mjs).

/** Where a line turns from what it is about to what was measured there. */
const MEASURED = /Simulated:|References:/;

/**
 * A finding's lasting name: its rule and what it is about (the tokens, the
 * file, the themes), without line numbers, measured values or wording, so a
 * verdict survives rewording and edits elsewhere in the file. Readable on
 * purpose: the verdict files are for people too.
 */
export function keyOf(rule, line) {
  const [before] = line.split(MEASURED);
  const subject = before
    .split(/: (?=[^`]*(?:`|$))/)[0]
    .replace(/:\d+(?= ›)/g, '')
    .replace(/\s*\(line \d+[^)]*\)/g, '')
    .trim();
  const ids = [...new Set([...before.matchAll(/`([^`]+)`/g)].map((m) => m[1]))].filter((id) => !subject.includes(`\`${id}\``)).sort();
  return `${rule} · ${subject}${ids.length ? ` · ${ids.join(', ')}` : ''}`;
}

/** Every `{a, b}` group in a written place, expanded: `x.{a, b}.y` is `x.a.y` and `x.b.y`. */
const expand = (place) => {
  const open = place.indexOf('{');
  if (open < 0) return [place];
  let depth = 0;
  let close = -1;
  for (let i = open; i < place.length; i++) {
    if (place[i] === '{') depth++;
    else if (place[i] === '}' && --depth === 0) {
      close = i;
      break;
    }
  }
  if (close < 0) return [place];
  const inner = [];
  let start = open + 1;
  depth = 0;
  for (let i = open + 1; i < close; i++) {
    if (place[i] === '{') depth++;
    else if (place[i] === '}') depth--;
    else if (place[i] === ',' && depth === 0) {
      inner.push(place.slice(start, i).trim());
      start = i + 1;
    }
  }
  inner.push(place.slice(start, close).trim());
  return inner.flatMap((x) => expand(place.slice(0, open) + x + place.slice(close + 1)));
};
/** A token as a verdict and a finding both name it, whatever theme or file prefix the report puts before it. */
export const norm = (id) => id.slice(id.lastIndexOf('/') + 1);
/** The tokens a finding's line names, with grouped places written out. */
export function placesOf(line) {
  const [before] = line.split(MEASURED);
  return new Set([...before.matchAll(/`([^`]+)`/g)].flatMap((m) => expand(m[1])).map(norm));
}
/** The tokens a verdict's key names: in its subject and in its list. */
export function idsOfKey(key) {
  const parts = key.split(' · ');
  const quoted = [...key.matchAll(/`([^`]+)`/g)].map((m) => m[1]);
  // The plain list keyOf adds last; a theme list in the subject (it may hold “ · ” too) ends in “)”.
  const last = parts.length > 2 ? parts.at(-1) : '';
  const listed = last && !/[`()]/.test(last) ? last.split(', ') : [];
  return [...new Set([...quoted, ...listed])].map(norm);
}
/** The file a verdict's key is about, when it names one. */
export const fileOfKey = (key) => /([\w./@-]+\.json[5c]?)/.exec(key.split(' · ')[1] ?? '')?.[1];
