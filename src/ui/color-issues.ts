import { VISIONS, type Vision } from "../color/cvd";
import { formatColor, type ColorInfo, type Gamut } from "../color/format";
import { formatContrast } from "../contrast/metrics";
import type { Model, Severity } from "../model/types";
import { glyphOf, type PairCheck, type PairGlyph } from "../semantic/pairs";
import type { PairRow, SiblingRow } from "../state/pairs";
import { swatchCanvas } from "./canvas";
import { h, soft } from "./dom";

/**
 * Contrast and color-blindness findings by the colors that fail, not by token
 * pair: many pairs alias the same two colors, and changing those colors (or
 * pointing the tokens elsewhere) is what fixes them all. Each finding is a
 * table: one row per color, its swatch and the base token it comes from on
 * the left, the tokens that use it in the failing pairs on the right.
 */

/** One color in a finding: how it looks, where it comes from, and the tokens that use it. */
export interface ColorUse {
  /** "Text", "Background", or a status token's role. */
  role: string;
  info: ColorInfo;
  /** The base tokens holding it (none when the tokens hold the value themselves). */
  bases: Set<string>;
  tokens: Set<string>;
}

export interface ColorFinding {
  key: string;
  sev: Severity;
  title: string;
  detail: string;
  /** The detail as a list: what it says, then its points (the color-vision types it fails with). */
  lead: string;
  points: string[];
  /** The foreground on its background, as first seen. None for a set of status colors. */
  sample?: { fg: ColorInfo; bg: ColorInfo; glyph: PairGlyph; /** The foreground token. */ of: string };
  themes: Set<string>;
  /** The tier views the pairs are in (Semantic tier · button). */
  where: Set<string>;
  /** The pairs or groups it covers (by id): how many is its size. */
  ids: Set<string>;
  colors: ColorUse[];
}

const hex = (c: ColorInfo) => formatColor(c, "hex").text;
const visionName = (v: Vision) => VISIONS.find((x) => x.id === v)!.label;
const RANK: Record<Severity, number> = { alert: 0, warning: 1, info: 2 };

/** The token a chain of aliases ends at: the base token holding the value. Undefined for a token that holds its own value. */
function baseOf(model: Model | undefined, id: string): string | undefined {
  let cur = model?.tokens.get(id);
  for (let k = 0; k < 32 && cur?.aliasOf; k++)
    cur = model!.tokens.get(cur.aliasOf);
  return cur && !cur.aliasOf && cur.id !== id ? cur.id : undefined;
}

function collect(
  out: Map<string, ColorFinding>,
  key: string,
  make: () => ColorFinding,
  add: (f: ColorFinding) => void,
  sev: Severity,
  theme: string | undefined,
  where: string,
) {
  let f = out.get(key);
  if (!f) out.set(key, (f = make()));
  if (RANK[sev] < RANK[f.sev]) f.sev = sev;
  if (theme) f.themes.add(theme);
  f.where.add(where);
  add(f);
}

function pairColors(
  r: PairRow,
  c: PairCheck,
  model: Model | undefined,
): ColorUse[] {
  const fgBase = baseOf(model, r.pair.fg);
  const bgBase = baseOf(model, r.pair.bg);
  return [
    {
      role: r.pair.kind === "text" ? "Text" : "Foreground",
      info: c.fg,
      bases: new Set(fgBase ? [fgBase] : []),
      tokens: new Set([r.pair.fg]),
    },
    {
      role: "Background",
      info: c.bg,
      bases: new Set(bgBase ? [bgBase] : []),
      tokens: new Set([r.pair.bg]),
    },
  ];
}

function merge(into: ColorUse[], from: ColorUse[]) {
  from.forEach((u, i) => {
    u.bases.forEach((b) => into[i]!.bases.add(b));
    u.tokens.forEach((t) => into[i]!.tokens.add(t));
  });
}

/** Failing contrast pairs, one finding per pair of colors (and kind, whose threshold differs). */
export function contrastFindings(
  rows: PairRow[],
  models: Model[],
  themes: string[],
  where: (r: PairRow) => string,
): ColorFinding[] {
  const out = new Map<string, ColorFinding>();
  for (const r of rows) {
    r.seen.normal.forEach((c, i) => {
      if (!c || c.pass) return;
      const miss = c.results.find((x) => !x.pass)!;
      const key = `${r.pair.kind}|${hex(c.fg)}|${hex(c.bg)}`;
      const colors = pairColors(r, c, models[i]);
      collect(
        out,
        key,
        () => ({
          key,
          sev: r.tone,
          title:
            r.pair.kind === "text" ? "Low text contrast" : "Low UI contrast",
          detail: `${formatContrast(miss.value, miss.level.metric)} of ${miss.level.threshold} (${miss.level.short}).`,
          lead: `${formatContrast(miss.value, miss.level.metric)} of ${miss.level.threshold} (${miss.level.short})`,
          points: [],
          sample: { fg: c.shown, bg: c.bg, glyph: glyphOf(r.pair), of: r.pair.fg },
          themes: new Set(),
          where: new Set(),
          ids: new Set(),
          colors: colors.map((u) => ({
            ...u,
            bases: new Set(),
            tokens: new Set(),
          })),
        }),
        (f) => {
          merge(f.colors, colors);
          f.ids.add(r.pair.id);
        },
        r.tone,
        themes[i],
        where(r),
      );
    });
  }
  return [...out.values()];
}

/** Pairs that fail only with a color-vision deficiency, one finding per pair of colors and the deficiencies they fail with. */
export function visionFindings(
  rows: PairRow[],
  models: Model[],
  themes: string[],
  where: (r: PairRow) => string,
): ColorFinding[] {
  const out = new Map<string, ColorFinding>();
  for (const r of rows) {
    r.seen.normal.forEach((c, i) => {
      if (!c) return;
      const fails = r.cvdFails.filter(
        (v) => r.seen[v][i] && !r.seen[v][i]!.pass,
      );
      if (!fails.length) return;
      const key = `${hex(c.fg)}|${hex(c.bg)}|${fails.join(",")}`;
      const colors = pairColors(r, c, models[i]);
      collect(
        out,
        key,
        () => ({
          key,
          sev: r.cvdTone,
          title: "Fails with color blindness",
          detail: `Drops below its level with ${fails.map((v: Vision) => VISIONS.find((x) => x.id === v)!.label).join(", ")}.`,
          lead: "Drops below its level with",
          points: fails.map((v) => visionName(v)),
          sample: { fg: c.shown, bg: c.bg, glyph: glyphOf(r.pair), of: r.pair.fg },
          themes: new Set(),
          where: new Set(),
          ids: new Set(),
          colors: colors.map((u) => ({
            ...u,
            bases: new Set(),
            tokens: new Set(),
          })),
        }),
        (f) => {
          merge(f.colors, colors);
          f.ids.add(r.pair.id);
        },
        r.cvdTone,
        themes[i],
        where(r),
      );
    });
  }
  return [...out.values()];
}

/** Status colors too alike: one finding per set of colors, each color with the status tokens that use it. */
export function siblingFindings(
  rows: SiblingRow[],
  models: Model[],
  themes: string[],
  min: number,
  where: (g: SiblingRow) => string,
): ColorFinding[] {
  const out = new Map<string, ColorFinding>();
  for (const g of rows) {
    g.checks.forEach((c, i) => {
      const fails = (c?.results ?? []).filter(
        (x) => !x.pass && x.vision !== "achroma",
      );
      if (!c || !fails.length) return;
      const byColor = new Map<string, ColorUse>();
      for (const { id, info } of c.colors) {
        const k = hex(info);
        const u = byColor.get(k) ?? {
          role: "",
          info,
          bases: new Set<string>(),
          tokens: new Set<string>(),
        };
        const base = baseOf(models[i], id);
        if (base) u.bases.add(base);
        u.tokens.add(id);
        byColor.set(k, u);
      }
      const visions = [...new Set(fails.map((x) => x.vision))];
      const key = `siblings|${[...byColor.keys()].sort().join(",")}|${visions.join(",")}`;
      collect(
        out,
        key,
        () => ({
          key,
          sev: g.tone ?? "warning",
          title: "Status colors too alike",
          detail: `Need a difference of ${min}; too close with ${visions.map((v) => VISIONS.find((x) => x.id === v)!.short).join(", ")}.`,
          lead: `Too close (under a difference of ${min}) with`,
          points: visions.map((v) => visionName(v)),
          themes: new Set(),
          where: new Set(),
          ids: new Set(),
          colors: [...byColor.values()].map((u) => ({
            ...u,
            bases: new Set(),
            tokens: new Set(),
          })),
        }),
        (f) => {
          for (const u of byColor.values()) {
            const into = f.colors.find((x) => hex(x.info) === hex(u.info));
            if (!into) continue;
            u.bases.forEach((b) => into.bases.add(b));
            u.tokens.forEach((t) => into.tokens.add(t));
          }
          f.ids.add(g.group.id);
        },
        g.tone ?? "warning",
        themes[i],
        where(g),
      );
    });
  }
  return [...out.values()];
}

/** A color's thumbnail, beside its role, base token and hex. */
const colorCell = (u: ColorUse, gamut: Gamut) =>
  h(
    "div",
    { class: "ct-cell" },
    swatchCanvas(u.info, gamut, false),
    h(
      "span",
      { class: "ct-name" },
      u.role ? h("small", { class: "ct-role" }, u.role) : null,
      ...[...u.bases].map((b) => h("code", { class: "ct-base" }, soft(b))),
      h("code", { class: "ct-hex" }, hex(u.info)),
    ),
  );

const tokenList = (u: ColorUse) =>
  h(
    "ul",
    null,
    [...u.tokens].sort().map((t) => h("li", null, h("code", null, soft(t)))),
  );

/** The finding's table: per color, its swatch, base token and hex; then the tokens that use it. */
export function colorTable(f: ColorFinding, gamut: Gamut) {
  return h(
    "table",
    { class: "color-table" },
    h(
      "thead",
      null,
      h(
        "tr",
        null,
        h("th", { scope: "col" }, "Color"),
        h("th", { scope: "col" }, "Tokens using it"),
      ),
    ),
    h(
      "tbody",
      null,
      f.colors.map((u) =>
        h(
          "tr",
          null,
          h("td", { class: "ct-color" }, colorCell(u, gamut)),
          h("td", { class: "ct-tokens" }, tokenList(u)),
        ),
      ),
    ),
  );
}

/** The same, stacked for narrow screens: each color, then the list of tokens that use it. */
export const colorStack = (f: ColorFinding, gamut: Gamut) =>
  h(
    "ul",
    { class: "color-stack" },
    f.colors.map((u) =>
      h(
        "li",
        null,
        colorCell(u, gamut),
        h("div", { class: "ct-tokens" }, h("small", { class: "ct-role" }, "Used by"), tokenList(u)),
      ),
    ),
  );
