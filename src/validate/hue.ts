import { lch } from '../color/format';
import { makeIssue } from '../model/build';
import type { Issue, Model, ThemeScope } from '../model/types';
import { tokenColor } from '../semantic/pairs';

/**
 * The OKLCH hues each color word is used for, from the first to the last going up (red runs through 0°).
 * Wide on purpose: a system's own idea of "blue" may lean to cyan or to violet. Only plain color words are
 * here; one that names a mood, a material or a brand (sky, mint, coral, sand) says too little about its hue.
 */
const HUES: Readonly<Record<string, readonly [number, number]>> = {
  red: [5, 40],
  orange: [35, 80],
  amber: [50, 100],
  yellow: [70, 115],
  lime: [105, 145],
  green: [115, 175],
  teal: [160, 215],
  cyan: [180, 240],
  blue: [220, 285],
  indigo: [255, 300],
  violet: [275, 325],
  purple: [280, 335],
  magenta: [315, 5],
  pink: [330, 25],
};
/** Words that say a hue less exactly: beside a plain one they can explain a color ("fuchsia-teal"), never put it in question. */
const ALSO: Readonly<Record<string, readonly [number, number]>> = {
  fuchsia: [315, 10],
  crimson: [0, 35],
  rose: [345, 30],
  brown: [30, 90],
  gold: [65, 110],
  turquoise: [170, 220],
  aqua: [180, 230],
  navy: [245, 290],
};
/** How far outside its word's hues a color has to be to read as another color. */
const MARGIN = 35;
/** Below this chroma the eye sees a tinted gray, whose hue says little. */
const CHROMATIC = 0.05;
/** Two steps of one scale closer than this in hue follow each other: a dark yellow bends toward brown, step by step. */
const BEND = 15;
/** Themes made for color blindness trade one hue for another on purpose. */
const FOR_COLOR_BLINDNESS = /color-?_? ?blind|colour-?_? ?blind|protan|deuteran|tritan|dalton|\bcvd\b/i;
/** Words that say the color goes with the one named, not that it is that color. */
const GOES_WITH = new Set(['on', 'contrast', 'inverse', 'inverted', 'opposite', 'complement', 'complementary', 'not', 'against', 'over']);

const words = (id: string) =>
  id
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z]+/);

/** Degrees from a hue to the nearest one of a range; 0 inside it. */
function outside(h: number, [from, to]: readonly [number, number]): number {
  const up = (a: number, b: number) => (b - a + 360) % 360;
  return up(from, h) <= up(from, to) ? 0 : Math.min(up(h, from), up(to, h));
}

/** The color word nearest in hue to `h`, for saying what the color looks like. */
const nearest = (h: number) => Object.entries(HUES).reduce((a, b) => (mid(h, b[1]) < mid(h, a[1]) ? b : a))[0];
function mid(h: number, [from, to]: readonly [number, number]): number {
  const m = (from + ((to - from + 360) % 360) / 2) % 360;
  return Math.abs(((h - m + 540) % 360) - 180);
}

/** The color a token's name says it is, when its hue is clearly another; undefined when they agree or can't be judged. */
export function hueMismatch(id: string, h: number, c: number): { word: string; looks: string } | undefined {
  if (c < CHROMATIC || Number.isNaN(h)) return undefined;
  const ws = words(id);
  if (ws.some((w) => GOES_WITH.has(w))) return undefined;
  const named = [...new Set(ws.filter((w) => w in HUES))];
  // A name with two color words (blue-green, red-orange) is right when either fits.
  if (!named.length || ws.some((w) => (HUES[w] ?? ALSO[w]) && outside(h, (HUES[w] ?? ALSO[w])!) <= MARGIN)) return undefined;
  return { word: named.at(-1)!, looks: nearest(h) };
}

/** The scale a step belongs to, by name: "yellow.100" and "yellow.1400" are one, "yellow" alone is its own. */
const scaleOf = (id: string) => id.replace(/[.\-_ ]?\d+$/, '');

/** Tokens whose name says one color while their value shows a clearly different one. */
export function hueRules(model: Model, scope: ThemeScope = {}): Issue[] {
  if (FOR_COLOR_BLINDNESS.test(JSON.stringify(scope))) return [];
  const swaps = new Set(model.files.filter((f) => FOR_COLOR_BLINDNESS.test(f.name)).map((f) => f.id));
  const found = new Map<string, { word: string; looks: string }>();
  /** Hues that fit their names, by scale: a token's name without its step. */
  const fitting = new Map<string, number[]>();
  for (const t of model.tokens.values()) {
    // One a group takes over from another by $extends is written, and judged, there.
    if (t.extendedFrom || swaps.has(t.fileId)) continue;
    const info = tokenColor(t, model.settings.acceptLegacy);
    const wrong = info && hueMismatch(t.id, info.oklch.h, info.oklch.c);
    if (wrong) found.set(t.id, wrong);
    else if (info && info.oklch.c >= CHROMATIC) fitting.set(scaleOf(t.id), [...(fitting.get(scaleOf(t.id)) ?? []), info.oklch.h]);
  }
  return [...found].flatMap(([id, { word, looks }]) => {
    const t = model.tokens.get(id)!;
    // The color comes from a token already named: that one is where the two part.
    if (t.aliasOf && found.has(t.aliasOf)) return [];
    const info = tokenColor(t, model.settings.acceptLegacy)!;
    if (fitting.get(scaleOf(id))?.some((h) => Math.abs(((h - info.oklch.h + 540) % 360) - 180) <= BEND)) return [];
    return [
      makeIssue('warning', 'references', 'tier-color-name', `The name says ${word}, but the color looks ${looks} (hue ${lch(info).h}°).`, {
        fileId: t.fileId,
        target: t.id,
        keyPath: [...t.keyPath, ...t.valuePath],
        pos: t.pos,
      }),
    ];
  });
}
