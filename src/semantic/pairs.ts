import { simulate, type Vision } from '../color/cvd';
import { colorInfo, infoFrom, likeness, stands, mapped, type ColorInfo } from '../color/format';
import { levelById, type ContrastTarget, type Level, type Metric } from '../contrast/levels';
import { contrast } from '../contrast/metrics';
import type { JPath } from '../json/cst';
import { modeValues } from '../model/modes';
import { PICK_FROM, tierNames, tiersOf, type Tier } from '../model/tiers';
import type { Edit, ListedPair, Model, Token } from '../model/types';

/**
 * Foreground/background pairs in the semantic layer, inferred from token
 * names and checked for contrast in every theme.
 *
 * A name is read as words (path segments split on "-", "_" and camelCase).
 * One word gives the role: a background (bg, surface, fill, container…) or a
 * foreground (text, fg, icon, border, on-…). The other words are the
 * modifiers, such as "danger" or "subtle hover". A foreground pairs with the
 * backgrounds that share its modifiers; one with no such background is
 * checked on the default background. "on-X" pairs with X itself, as in
 * Material's primary / on-primary.
 */

/** Text must pass the text level; icons, borders and other UI parts the non-text one. */
export type PairKind = 'text' | 'ui';

export interface Pair {
  /** `${fg}|${bg}`. */
  id: string;
  fg: string;
  bg: string;
  kind: PairKind;
  /** Inferred from the names, added by the user on the page, or listed in the settings (`pairs`). */
  source: 'name' | 'user' | 'list';
}

/** The user's changes to the detected pairs. In memory only: token names are token data. */
export interface PairEdits {
  added: readonly Pair[];
  removed: readonly string[];
  kinds: Readonly<Record<string, PairKind>>;
}

export const NO_PAIR_EDITS: PairEdits = { added: [], removed: [], kinds: {} };

export const pairId = (fg: string, bg: string) => `${fg}|${bg}`;

const BG = new Set(['bg', 'background', 'backgrounds', 'surface', 'surfaces', 'fill', 'canvas', 'container', 'backdrop']);
const TEXT = new Set(['fg', 'foreground', 'text', 'content', 'label', 'link', 'on', 'ink']);
const UI = new Set(['icon', 'icons', 'border', 'borders', 'outline', 'stroke', 'divider', 'separator', 'ring']);
/** Words that say nothing about which pair a token belongs to. "default" is the same as no modifier. */
const NOISE = new Set(['color', 'colors', 'colour', 'colours', 'semantic', 'semantics', 'sys', 'alias', 'aliases', 'theme', 'default', 'base']);
/**
 * Words for a surface family of its own, whose foregrounds sit on it rather than on the page: light
 * text for strong fills in a light theme, and the other way round. (Atlassian, Carbon, Fluent
 * and others; "reversed" and "knockout" are the print terms for it.) Only words that say inversion
 * outright: "emphasis", "strong", "contrast" or "white" say how a color looks, not that it is inverted,
 * and "negative" is a status.
 */
const INVERSE = new Set(['inverse', 'inverted', 'invert', 'reversed', 'reverse', 'knockout']);
/** Words that rank a foreground among others of its family, without naming another surface. */
const RANK = new Set(['primary', 'secondary', 'tertiary', 'link', 'new']);
/** Interaction states: a state of a foreground sits where the foreground does. */
const STATES = new Set(['hover', 'hovered', 'active', 'pressed', 'focus', 'focused', 'visited', 'selected']);
/** Roles that also tell variants apart, so they stay in the modifiers: primary-container is not primary. */
const KEPT = new Set(['container']);
/**
 * Intensity words. On a background they say how strong it is, and every
 * system has a scale of its own: Primer and Equinor muted / emphasis,
 * Atlassian subtle / bold, Paste weak / strong. A low one is a surface text
 * sits on; a high one is a fill, which carries text of its own (inverse,
 * on-emphasis). On a foreground the same word says how strong the text is,
 * so it doesn't name the background it sits on: strong text is for weak
 * backgrounds, not for strong fills. (Primer's and Paste's declared pairs;
 * Atlassian's bolder text on its bolder fills, reviewed as misreadings.)
 */
const LOW = new Set(['muted', 'subtle', 'subtler', 'subtlest', 'weak', 'weaker', 'weakest', 'faint', 'inset']);
const HIGH = new Set(['emphasis', 'bold', 'bolder', 'boldest', 'strong', 'stronger', 'strongest']);

/** A token name as lowercase words: path segments split on "-", "_" and camelCase. */
export const words = (id: string) =>
  id
    .split('.')
    .flatMap((seg) => seg.replace(/([a-z0-9])([A-Z])/g, '$1-$2').split(/[-_\s]+/))
    .map((w) => w.toLowerCase())
    .filter(Boolean);

export interface Parsed {
  id: string;
  role: 'bg' | 'fg' | 'none';
  kind: PairKind;
  /** "on-X": pairs with X, whatever its role. */
  on: boolean;
  key: string;
  /** A line around a shape (border, outline): it must stand out from what is around the shape, not from its own fill. */
  edge: boolean;
  /**
   * Its intensity words (LOW, HIGH) after the role word, where they qualify the token itself
   * (`bgColor.accent.emphasis`). Before it they name what it belongs to (`action.strong.confirm.background`).
   */
  level: string[];
}

/** Foreground words for a line around a shape rather than a mark on it. */
const EDGE = new Set(['border', 'borders', 'outline', 'outlines', 'stroke', 'ring', 'frame', 'edge', 'divider', 'dividers', 'separator', 'separators']);

/**
 * How a pair is drawn: "Aa" for text, a line around the background for
 * borders and outlines, a ring and bar for other UI parts (icons…). A pair
 * set to text is drawn as text, whatever its name.
 */
export type PairGlyph = 'text' | 'border' | 'ui';
export const glyphOf = (pair: Pick<Pair, 'fg' | 'kind'>): PairGlyph =>
  pair.kind === 'text' ? 'text' : words(pair.fg).some((w) => EDGE.has(w)) ? 'border' : 'ui';

/** Words for a component nobody can use right now: WCAG 1.4.3 and 1.4.11 don't ask it for contrast. */
const INACTIVE = new Set(['disabled', 'inactive']);
/**
 * Words that make a line low-emphasis or decorative by design: a subtle or
 * muted border, a divider, a separator. WCAG 1.4.11 asks contrast only of a
 * border that shows a component; one a system names this way usually
 * doesn't, so WCAG doesn't require it. (Seen in Carbon, Primer,
 * Designsystemet and Atlassian.)
 */
const LOW_EMPHASIS = new Set(['subtle', 'subtler', 'subtlest', 'muted', 'faint', 'decorative', 'divider', 'dividers', 'separator', 'separators']);
/** Whether a pair is exempt from WCAG's contrast levels: a disabled or inactive state, or a low-emphasis line. */
export const isInactive = (pair: Pick<Pair, 'fg' | 'bg'>) =>
  [...words(pair.fg), ...words(pair.bg)].some((w) => INACTIVE.has(w)) || (words(pair.fg).some((w) => EDGE.has(w)) && words(pair.fg).some((w) => LOW_EMPHASIS.has(w)));

/** Whether a name has a background or foreground role word: true for `text.danger`, false for `red.500`. */
export const hasRole = (ws: readonly string[]) => ws.some((w) => BG.has(w) || TEXT.has(w) || UI.has(w));

const isRole = (w: string) => BG.has(w) || TEXT.has(w) || UI.has(w);

/** Controls that are on or off, and words for the theme a name ends with. */
const SWITCHED = new Set(['toggle', 'switch', 'segmented', 'checkbox', 'radio', 'tab', 'tabs']);
const THEMES = new Set(['day', 'night', 'light', 'dark']);

/**
 * Whether "on" says what a foreground sits on ("on-primary"). At the end of a name that has a background word and
 * names a control that is on or off, it is that control's state: `segmented-control-surface-contrast-on` is the
 * background of the selected segment, not text on it. (Backpack.)
 */
function sitsOn(ws: readonly string[]): boolean {
  const at = ws.lastIndexOf('on');
  if (at < 0) return false;
  const state = ws.slice(at + 1).every((w) => THEMES.has(w)) && ws.indexOf('on') === at && ws.slice(0, at).some((w) => BG.has(w)) && ws.some((w) => SWITCHED.has(w));
  return !state;
}

/**
 * Where a name's role word is: the last one, nearest the token, since the
 * words before it name what it belongs to (`button.outline.bgColor` is a
 * background of the outline button, not an outline). An "on-" name is the
 * exception: "on" makes it a foreground of what follows.
 */
function roleAt(ws: readonly string[]): number {
  if (sitsOn(ws)) return ws.findIndex(isRole);
  for (let i = ws.length - 1; i >= 0; i--) if (isRole(ws[i]!) && ws[i] !== 'on') return i;
  return -1;
}

export function parse(id: string): Parsed {
  const ws = words(id);
  const on = sitsOn(ws);
  const at = roleAt(ws);
  const w = ws[at];
  let role: Parsed['role'] = w === undefined ? 'none' : TEXT.has(w) ? 'fg' : UI.has(w) ? 'fg' : 'bg';
  const kind: PairKind = w !== undefined && UI.has(w) && !on ? 'ui' : 'text';
  // "on-surface-icon" is a foreground even though "surface" came first.
  if (on) role = 'fg';
  // An "on-" name drops every role word, as it pairs with what it sits on; any other drops only its own.
  const key = ws.filter((x, i) => !NOISE.has(x) && (KEPT.has(x) || (on ? !isRole(x) : i !== at))).sort().join(' ');
  const level = on || at < 0 ? [] : ws.slice(at + 1).filter((x) => LOW.has(x) || HIGH.has(x));
  return { id, role, kind, on, key, edge: !on && w !== undefined && EDGE.has(w), level };
}

/** A name with its role word blanked out, e.g. "color.*.default" for `color.bg.default` and `color.fg.default`. */
function shape(id: string): string {
  const ws = words(id);
  const at = roleAt(ws);
  return ws.map((w, i) => (i === at ? '*' : w)).join('.');
}

/**
 * The surface a token's description puts it on, as the words that surface
 * must have: "Use for text on subtle blue accent backgrounds" gives
 * [["subtle", "blue", "accent"]], "links on inverse or dark surfaces" gives
 * [["inverse"], ["dark"]] (either), "tiles on layer 01" gives
 * [["layer", "01"]]. Undefined when it names none. A description says how a
 * token is used, so it wins over what its name suggests. (Seen in Atlassian,
 * GitLab and Carbon.)
 */
export function describedSurface(description: string | undefined): string[][] | undefined {
  if (!description) return undefined;
  const d = description.toLowerCase();
  const layer = d.match(/\bon (?:the )?layer[- ]?(\d+)\b/);
  if (layer) return [['layer', layer[1]!.padStart(2, '0')]];
  const m = d.match(/\bon (?:a |an |the )?((?:[a-z0-9-]+ ){0,5}?)(?:backgrounds?|surfaces?|fills?)\b/);
  if (!m) return undefined;
  const skip = new Set(['a', 'an', 'the', 'color', 'colour', 'colors', 'any', 'all', 'default']);
  const options = m[1]!
    .trim()
    .split(/\s+(?:or|and)\s+/)
    .map((o) => o.split(/\s+/).filter((w) => w && !skip.has(w)));
  // "subtlest and subtler blue accent backgrounds": a lone word shares the last option's noun, so it is
  // [subtlest, blue, accent] or [subtler, blue, accent]. (Atlassian.)
  const last = options[options.length - 1]!;
  for (const o of options.slice(0, -1)) if (o.length === 1 && last.length > 1) o.push(...last.slice(1));
  // "non-bold backgrounds" says what it isn't on; nothing to require.
  if (options.some((o) => o.some((w) => w.startsWith('non-')))) return undefined;
  const real = options.filter((o) => o.length);
  return real.length ? real : undefined;
}

/** Whether a background fits the surface a description names: it has every word of one of its options, in its name or its own description. */
const fits = (surface: string[][], bg: string, bgDescription?: string) => {
  const ws = new Set([...words(bg), ...(bgDescription ? bgDescription.toLowerCase().split(/[^a-z0-9]+/) : [])]);
  return surface.some((o) => o.every((w) => ws.has(w)));
};

/** What detectPairs is told besides the names. */
export interface PairHints {
  /** Foregrounds with pairs listed in the settings: where the names give them no background of their own, the page isn't assumed. */
  listed?: ReadonlySet<string>;
}

/** Pairs inferred from the names of `ids` (color tokens), in the order of their foregrounds. `backgrounds` are tokens whose own description calls them a background, whatever their name says; `descriptions` are the tokens' descriptions, whose stated surface wins over the name. */
export function detectPairs(ids: readonly string[], backgrounds: ReadonlySet<string> = new Set(), descriptions: ReadonlyMap<string, string> = new Map(), hints: PairHints = {}): Pair[] {
  const parsed = ids.map(parse).map((p) => (backgrounds.has(p.id) && p.role === 'fg' ? { ...p, role: 'bg' as const, kind: 'text' as const, on: false, edge: false } : p));
  const bgs = parsed.filter((p) => p.role === 'bg');
  const byKey = (list: Parsed[], key: string) => list.filter((p) => p.key === key);
  const defaults = byKey(bgs, '');
  const isReversed = (p: Parsed) => p.key.split(' ').some((w) => INVERSE.has(w));
  const inverse = bgs.filter((b) => INVERSE.has(b.key));
  const plain = new Map(parsed.filter((p) => p.role === 'none').map((p) => [words(p.id).join(' '), p]));
  /**
   * The color a foreground is named after, where the two are named as one couple: `primary` and
   * `primary-foreground` (shadcn), `primary-content` (daisyUI), `primary.main` and `primary.contrastText`
   * (MUI). The name says it sits on that color. `brand.text` isn't one: it may as well be text in the brand's color.
   */
  const isContrastText = (fg: Parsed) => {
    const ws = words(fg.id);
    return ws.at(-2) === 'contrast' && ['text', 'foreground', 'content'].includes(ws.at(-1)!) && !['high', 'low', 'increased', 'more'].includes(ws.at(-3) ?? '');
  };
  const coupleOf = (fg: Parsed): Parsed | undefined => {
    const ws = words(fg.id);
    const contrast = isContrastText(fg);
    if (!contrast && ws.at(-1) !== 'foreground' && ws.at(-1) !== 'content') return undefined;
    const name = ws.slice(0, contrast ? -2 : -1);
    if (!name.some((w) => !NOISE.has(w))) return undefined;
    return plain.get(name.join(' ')) ?? (contrast ? plain.get([...name, 'main'].join(' ')) : undefined);
  };
  /**
   * "critical-on-bg-fill" names its background in full: the one whose words are those before "on"
   * and those after it (`bg-fill-critical`), not any background that is critical. (Polaris.)
   */
  const namedOn = (fg: Parsed): Parsed[] => {
    const ws = words(fg.id);
    const at = ws.lastIndexOf('on');
    if (at < 0 || !ws.slice(at + 1).some((w) => BG.has(w)) || !ws.slice(at + 1).some((w) => BG.has(w) && w !== 'background' && w !== 'bg')) return [];
    const bag = (xs: string[]) => xs.filter((w) => !NOISE.has(w)).sort().join(' ');
    const want = bag([...ws.slice(0, at).filter((w) => !TEXT.has(w) && !UI.has(w)), ...ws.slice(at + 1)]);
    return bgs.filter((b) => bag(words(b.id)) === want);
  };
  const high = (p: Parsed) => p.level.some((w) => HIGH.has(w));
  /** The key without the token's own intensity words: what it is a background or foreground of. */
  const core = (p: Parsed) => {
    const left = [...p.level];
    return p.key
      .split(' ')
      .filter((w) => {
        const i = left.indexOf(w);
        if (w && i < 0) return true;
        if (i >= 0) left.splice(i, 1);
        return false;
      })
      .join(' ');
  };
  const lowOnly = (p: Parsed) => p.level.length > 0 && !high(p);
  // The page's surfaces: the default background and its low-intensity variants (`bgColor.muted`, `bgColor.inset`).
  const pageSurfaces = bgs.filter((b) => b.key === '' || (core(b) === '' && lowOnly(b)));
  /**
   * Where a foreground not tied to a fill of its own also sits: the page's surfaces and its own
   * role's low-intensity backgrounds. Tied: its role has a background with no intensity word
   * (`surface.color.critical` for `foreground.color.critical`), or it is for inverse surfaces.
   * None then: it pairs as named.
   */
  const surfacesOf = (fg: Parsed): Parsed[] => {
    const c = core(fg);
    const own = c.split(' ');
    if (own.some((w) => INVERSE.has(w) || STATES.has(w))) return [];
    if (c && bgs.some((b) => !b.level.length && core(b) === c)) return [];
    const low = c ? bgs.filter((b) => core(b) === c && lowOnly(b)) : [];
    // A foreground named for a component (words before its role word: `tooltip.text.color.subtle`,
    // `codeMirror.syntax.fgColor.comment`) sits where that component puts it, not on the page's surfaces.
    const ws = words(fg.id);
    if (ws.slice(0, roleAt(ws)).some((w) => !NOISE.has(w))) return low;
    return [...pageSurfaces, ...low];
  };
  const pairs = new Map<string, Pair>();
  for (const fg of parsed.filter((p) => p.role === 'fg')) {
    // A border shows a shape's edge against what surrounds it (WCAG 1.4.11), so it is checked on the
    // default backgrounds, never on the fill it surrounds.
    // "on-color" names no fill (only a word like "color"): it sits on colored fills, not the page, so it has no pair to infer.
    // "on-surface" names one.
    if (fg.on && !fg.key) {
      const ws = words(fg.id);
      if (!ws.slice(ws.indexOf('on') + 1).some((w) => BG.has(w))) continue;
    }
    const reversed = isReversed(fg);
    const couple = !fg.on && !fg.edge ? coupleOf(fg) : undefined;
    if (couple) {
      const id = pairId(fg.id, couple.id);
      pairs.set(id, { id, fg: fg.id, bg: couple.id, kind: fg.kind, source: 'name' });
      continue;
    }
    let match = fg.on && namedOn(fg).length ? namedOn(fg) : fg.edge ? (reversed ? [] : defaults) : byKey(bgs, fg.key);
    // "on-primary" sits on "primary", which has no background word of its own.
    if (fg.on) match = [...match, ...byKey(parsed.filter((p) => p.role === 'none'), fg.key)];
    // One for inverse surfaces (`link-inverse-visited`, `text.secondary.inverse`) sits on the inverse background.
    // With none, or named for another color too (`text.warning.inverse`), the files don't say which fill it is for:
    // it has no pair to infer, and the page is the one place it isn't meant for.
    // An edge can be either: one system's inverse border edges inverse surfaces, another's is the page's strongest.
    if (!match.length && reversed) {
      if (fg.edge) continue;
      const ws = fg.key.split(' ').filter(Boolean);
      if (ws.some((w) => INVERSE.has(w)) && ws.every((w) => INVERSE.has(w) || STATES.has(w) || RANK.has(w) || LOW.has(w) || HIGH.has(w))) match = inverse;
      if (!match.length) continue;
    }
    // Its backgrounds are listed in the settings, and its name matches none: what it would be checked on is a guess.
    if (hints.listed?.has(fg.id) && (fg.edge || !match.length)) continue;
    // An "on-" name says what it sits on; with nothing of that name, it isn't on the page either.
    if (!match.length && fg.on) continue;
    // A foreground named for a component, with no background of its own name, sits on its component's own
    // background where the files give one (`header.fgColor.logo` on `header.bgColor`), not on the page.
    if (!match.length && !fg.edge) {
      const ws = words(fg.id);
      const component = ws.slice(0, roleAt(ws)).filter((w) => !NOISE.has(w)).sort().join(' ');
      if (component && component !== fg.key) match = byKey(bgs, component);
    }
    if (!match.length) match = defaults;
    // Of several candidates, keep those named in the same shape: color.fg goes with
    // color.bg, color.fg.default with color.bg.default, not across.
    const same = match.filter((bg) => shape(bg.id) === shape(fg.id));
    if (same.length) match = same;
    // A description that puts the foreground on a surface keeps only backgrounds of that surface;
    // with none of them, the pair isn't one DTsanity can tell, so it isn't checked.
    // The same high-intensity word on both sides doesn't make a pair: a strong text is not for a strong fill.
    if (!fg.on && high(fg)) match = match.filter((bg) => !high(bg));
    if (!match.length && !fg.on) match = defaults;
    // Text and icons not tied to a fill of their own sit on the page's surfaces (the default background and its
    // low-intensity variants), and on the low-intensity backgrounds of their own role: `fgColor.accent` on
    // `bgColor.default`, `bgColor.muted` and `bgColor.accent.muted`. (Primer's and Paste's declared pairs.)
    // Not where a description speaks of surfaces DTsanity can't name ("on non-bold backgrounds"): it governs.
    const unnamed = /\bon (?:a |an |the )?(?:[a-z0-9-]+ ){0,5}?(?:backgrounds?|surfaces?|fills?)\b/.test(descriptions.get(fg.id)?.toLowerCase() ?? '') && !describedSurface(descriptions.get(fg.id));
    if (!fg.on && !fg.edge && !unnamed && !reversed) {
      // Of several default backgrounds, the one named in the foreground's own shape, as above.
      const more = surfacesOf(fg);
      const plain = more.filter((bg) => bg.key === '');
      const own = plain.filter((bg) => shape(bg.id) === shape(fg.id));
      const keep = own.length ? more.filter((bg) => bg.key !== '' || own.includes(bg)) : more;
      match = [...match, ...keep.filter((bg) => !match.includes(bg))];
    }
    const surface = describedSurface(descriptions.get(fg.id));
    if (surface) match = match.filter((bg) => fits(surface, bg.id, descriptions.get(bg.id)));
    for (const bg of match) {
      if (bg.id === fg.id) continue;
      const id = pairId(fg.id, bg.id);
      pairs.set(id, { id, fg: fg.id, bg: bg.id, kind: fg.kind, source: 'name' });
    }
  }
  return [...pairs.values()];
}

/**
 * The page background of a set: the first background whose name has no
 * modifier beyond role words (`background.color.default`, `color.bg`). A
 * translucent background is drawn over it, so it is blended over it before
 * it is measured.
 */
export function pageBackground(ids: readonly string[]): string | undefined {
  return ids.map(parse).find((p) => p.role === 'bg' && p.key === '')?.id;
}

/** Words that leave a background a plain surface of the page: `bg.body`, `surface.primary`, `elevation.surface`, `background.1`. */
const PLAIN = new Set(['page', 'body', 'app', 'root', '$root', 'global', 'primary', 'standard', 'elevation', 'layer', 'level', '0', '1', '00', '01']);
/** What lies over a page rather than being one. */
const SCRIM = new Set(['backdrop', 'overlay', 'scrim', 'fill']);
/** Words for the theme a name belongs to, where the themes are written into the names (`CANVAS_DAY`, `Dark.elevation.surface`). */
const THEME = new Set(['light', 'dark', 'day', 'night', 'dim', 'dimmer', 'dimmed', 'increased', 'contrast']);
/** Those that name a mode outright: a surface of one isn't under a background of another. */
const MODE = new Set(['light', 'dark', 'day', 'night']);
const pieces = (id: string) => words(id).flatMap((w) => w.split(/[^a-z0-9$]+/)).filter(Boolean);

/**
 * Words for a surface's elevation or emphasis among the others of its theme (`surface.raised`,
 * `background.subtle`, `bg.secondary`): a page has several, and what is see-through may lie on any.
 */
const ELEVATION = new Set([
  ...LOW, ...HIGH,
  'secondary', 'tertiary', 'quaternary', 'alternative', 'alternate', 'alt', 'raised', 'elevated', 'sunken', 'floating', 'overlay', 'sticky', 'section', 'card', 'panel', 'lowest', 'low', 'high', 'highest',
]);
/** A surface further than this from the page's own color is a fill, not an elevation of it. */
const ELEVATION_CONTRAST = 1.6;
/**
 * A strong one is a fill sooner: some systems' "strong" is one step from the page (Helios), others' carries
 * text of its own (Primer's `bgColor.emphasis`, GitLab's `strong` in its dark theme).
 */
const STRONG_CONTRAST = 1.2;
const surfaceLimit = (id: string) => (words(id).some((w) => HIGH.has(w)) ? STRONG_CONTRAST : ELEVATION_CONTRAST);

export interface Surfaces {
  /** Stand-ins for the page background, the plainest first. */
  plain: string[];
  /** Every surface of the page: plain, elevated or emphasized. */
  all: string[];
}

/**
 * What a see-through background may sit on: the set's surfaces, to be used in the themes where they
 * are opaque. A surface's name has nothing beyond words for a page (PLAIN) or an elevation, the words
 * most color tokens of the set share (a prefix), and the theme's, which must be the background's own.
 * So a status, a brand, a component or an inverse surface is never one. A background named for a mode
 * (`badge.dark-mode.background`) sits on surfaces of that mode only: on another, it isn't known what
 * is under it.
 */
export function pageSurfacesFor(ids: readonly string[]): (id: string) => Surfaces {
  const count = new Map<string, number>();
  for (const id of ids) for (const w of new Set(pieces(id))) count.set(w, (count.get(w) ?? 0) + 1);
  const shared = (w: string) => (count.get(w) ?? 0) > ids.length / 2;
  const surfaces = ids.flatMap((id) => {
    if (parse(id).role !== 'bg') return [];
    const ws = pieces(id);
    const extra = ws.filter((w) => !BG.has(w) && !NOISE.has(w) && !shared(w));
    const theme = extra.filter((w) => THEME.has(w));
    const rest = extra.filter((w) => !THEME.has(w));
    // Never what covers a page (a backdrop), nor a role's tint (`primary.weak`), though `primary` alone is a page.
    if (ws.some((w) => w === 'fill' || w === 'backdrop' || w === 'scrim') || (rest.includes('primary') && rest.length > 1) || (ws.includes('container') && rest.some((w) => !PLAIN.has(w))) || rest.some((w) => !PLAIN.has(w) && !ELEVATION.has(w) && !/^\d{1,2}$/.test(w))) return [];
    const plain = !ws.some((w) => SCRIM.has(w)) && rest.every((w) => PLAIN.has(w));
    // A container is a part of the page; a canvas or background is the page itself.
    return [{ id, theme, plain, rank: rest.length + (ws.includes('container') ? 2 : 0) }];
  });
  return (id) => {
    const own = new Set(pieces(id));
    const fit = surfaces
      .filter((s) => s.id !== id && s.theme.every((w) => own.has(w)) && [...own].every((w) => !MODE.has(w) || shared(w) || s.theme.includes(w)))
      .sort((a, b) => b.theme.length - a.theme.length || a.rank - b.rank);
    return { plain: fit.filter((s) => s.plain).map((s) => s.id), all: fit.map((s) => s.id) };
  };
}

/** For each background whose description names the surface it is on, which surfaces fit it. */
export const describedOn = (descriptions: ReadonlyMap<string, string>) => (id: string) => {
  const surface = describedSurface(descriptions.get(id));
  return surface && ((s: string) => fits(surface, s, descriptions.get(s)));
};

/**
 * Backgrounds the page isn't beneath, though nothing else is known to be: one named for an
 * inverse surface (`button.tertiary.bg-inverted`), or one whose description puts it on a
 * surface the page isn't ("the remove button background on a dark background color"). Seen
 * through, such a background shows a surface the files don't give, so it can't be measured.
 */
export function offPage(ids: readonly string[], descriptions: ReadonlyMap<string, string>, page: string | undefined, surfaces?: (id: string) => Surfaces): Set<string> {
  const out = new Set<string>();
  for (const p of ids.map(parse)) {
    if (p.role !== 'bg' || p.id === page) continue;
    const surface = describedSurface(descriptions.get(p.id));
    if (p.key.split(' ').some((w) => INVERSE.has(w)) || (surface && ![...(page ? [page] : []), ...(surfaces?.(p.id).all ?? [])].some((s) => fits(surface, s, descriptions.get(s))))) out.add(p.id);
  }
  return out;
}

/**
 * The backgrounds nested components are drawn on. A component whose name
 * extends another's sits inside it (`buttonCounter`, `button-counter` in
 * `button`), so its background is drawn on its parent's background of the
 * same variant and state: `buttonCounter.outline.bgColor.hover` on
 * `button.outline.bgColor.hover`, not on the page. Only where the parent has
 * that very path past its name; the nearest parent wins (`buttonCounterBadge`
 * sits in `buttonCounter` before `button`). `components` gives each component
 * background its path and where its component name is in it.
 */
export function parentBackgrounds(components: ReadonlyMap<string, { path: readonly string[]; at: number }>): Map<string, string> {
  const slots = new Map<string, { id: string; ws: string[] }[]>();
  const slotOf = (path: readonly string[], at: number) => JSON.stringify([at, ...path.map((seg, i) => (i === at ? '' : seg))]);
  for (const [id, { path, at }] of components) {
    if (at < 0 || parse(id).role !== 'bg') continue;
    const key = slotOf(path, at);
    slots.set(key, [...(slots.get(key) ?? []), { id, ws: words(path[at]!) }]);
  }
  const parents = new Map<string, string>();
  for (const list of slots.values()) {
    for (const child of list) {
      const parent = list
        .filter((c) => c.ws.length < child.ws.length && c.ws.every((w, i) => child.ws[i] === w))
        .sort((a, b) => b.ws.length - a.ws.length)[0];
      if (parent) parents.set(child.id, parent.id);
    }
  }
  return parents;
}

/** The settings' pairs whose two tokens are colors here. What the foreground is used as, when not given, is read from its name. */
export function listedPairs(list: readonly ListedPair[], ids: ReadonlySet<string>): Pair[] {
  return list.flatMap((p) => {
    if ('unread' in p || p.fg === p.bg || !ids.has(p.fg) || !ids.has(p.bg)) return [];
    const named = parse(p.fg);
    return [{ id: pairId(p.fg, p.bg), fg: p.fg, bg: p.bg, kind: p.kind ?? (named.role === 'fg' ? named.kind : 'text'), source: 'list' as const }];
  });
}

/** Detected pairs with the user's additions, removals and kind changes. */
export function applyPairEdits(detected: readonly Pair[], edits: PairEdits): Pair[] {
  const removed = new Set(edits.removed);
  const seen = new Set(detected.map((p) => p.id));
  return [...detected, ...edits.added.filter((p) => !seen.has(p.id))]
    .filter((p) => !removed.has(p.id))
    .map((p) => (edits.kinds[p.id] ? { ...p, kind: edits.kinds[p.id]! } : p));
}

/**
 * How much contrast a theme must have: standard, or enhanced for a theme
 * meant for low vision (high contrast, increased contrast).
 */
export type ContrastLevel = 'standard' | 'enhanced';

/** The level a theme must meet: the project's, or the theme's own when it raises it. */
export const levelOf = (project: ContrastLevel, theme?: ContrastLevel): ContrastLevel => (project === 'enhanced' || theme === 'enhanced' ? 'enhanced' : 'standard');

/** The level each target requires of a pair: the text level, or the non-text one for UI parts. */
const REQUIRED: Record<ContrastLevel, Record<PairKind, Record<ContrastTarget, string>>> = {
  // WCAG passes at AA; AAA is shown as a level reached, not required.
  standard: { text: { wcag: 'aa', apca: 'lc60' }, ui: { wcag: 'aa-large', apca: 'lc45' } },
  // AAA for text (WCAG 1.4.6); WCAG has no stricter level for non-text, so UI parts stay at 3:1. APCA: body text and content text levels.
  enhanced: { text: { wcag: 'aaa', apca: 'lc75' }, ui: { wcag: 'aa-large', apca: 'lc60' } },
};

export function requiredLevels(kind: PairKind, targets: readonly ContrastTarget[], level: ContrastLevel = 'standard'): Level[] {
  const ids = [...new Set(targets.map((t) => REQUIRED[level][kind][t]))];
  return ids.map((id) => levelById(id)!);
}

export interface PairCheck {
  fg: ColorInfo;
  bg: ColorInfo;
  /** The foreground as it shows on the background (composited when translucent). */
  shown: ColorInfo;
  values: Partial<Record<Metric, number>>;
  /** Each required level and whether it passes. */
  results: { level: Level; value: number; pass: boolean }[];
  pass: boolean;
  /** A translucent background as written, and what it was blended over: `bg` is then the blend. */
  under?: {
    bg: ColorInfo;
    /** The opaque color beneath it: the page, or the parent component's background. */
    page: ColorInfo;
    /** The parent component's background it sits on; undefined when it sits on the page. */
    parent?: string;
    /** The surface of the page it holds least on, where that isn't the page background itself. */
    surface?: string;
  };
}


/** A translucent foreground blended over its (opaque) background, in sRGB as a screen does. */
export function over(fg: ColorInfo, bg: ColorInfo): ColorInfo {
  const a = fg.oklch.alpha;
  if (a >= 1) return fg;
  const f = mapped(fg, 'srgb').coords;
  const b = mapped(bg, 'srgb').coords;
  const coords = f.map((x, i) => a * (Number(x) || 0) + (1 - a) * (Number(b[i]) || 0)) as [number, number, number];
  return infoFrom({ space: mapped(bg, 'srgb').space, coords, alpha: 1 });
}

/**
 * The color a token shows: the value of a color token, or the color part of a
 * composite border. `css` reads colors written as CSS strings, when legacy formats are on.
 */
export function tokenColor(t: Token | undefined, css = false): ColorInfo | undefined {
  if (!t || t.resolution !== 'ok') return undefined;
  if (t.type === 'color') return colorInfo(t.value, css);
  if (t.type === 'border' && t.value && typeof t.value === 'object') return colorInfo((t.value as { color?: unknown }).color, css);
  return undefined;
}

const REF = /^\{([^{}]+)\}$/;

/**
 * The reference that gives a token its color, and where it is written: the
 * whole value of a color alias, or the `color` part of a composite border.
 * Undefined for a literal color, or a border that is an alias of another border.
 */
export function colorRef(t: Token): { target: string; path: JPath } | undefined {
  if (t.extendedFrom) return undefined;
  if (t.type === 'color' && t.aliasOf) return { target: t.aliasOf, path: [...t.keyPath, ...t.valuePath] };
  if (t.type === 'border' && !t.aliasOf && t.rawValue && typeof t.rawValue === 'object') {
    const color = (t.rawValue as { color?: unknown }).color;
    const m = typeof color === 'string' ? REF.exec(color) : null;
    if (m) return { target: m[1]!, path: [...t.keyPath, ...t.valuePath, 'color'] };
  }
  return undefined;
}

/**
 * Where a token's color is written, and the token it references there if
 * any: the whole value of a color token, or the `color` part of a composite
 * border. Undefined for a border that is an alias of another border, or a
 * token copied in by `$extends`.
 */
export function colorSlot(t: Token): { target?: string; path: JPath } | undefined {
  if (t.extendedFrom) return undefined;
  const ref = colorRef(t);
  if (ref) return ref;
  if (t.type === 'color' && !t.aliasOf) return { path: [...t.keyPath, ...t.valuePath] };
  if (t.type === 'border' && !t.aliasOf && t.rawValue && typeof t.rawValue === 'object' && 'color' in t.rawValue) return { path: [...t.keyPath, ...t.valuePath, 'color'] };
  return undefined;
}

/**
 * The edit that points a token's color at `target`, whether it is a
 * reference now or a value of its own. With `mode`, the theme reading that
 * mode should change alone: if it reads the plain `$value`, which other modes
 * share, the color goes into the token's entry for this mode instead (in the
 * mode shape the token already uses, or `$extensions.mode`), and the other
 * modes keep reading `$value`.
 */
export function pointColor(model: Model, id: string, target: string, mode?: string): Edit | undefined {
  const t = model.tokens.get(id);
  const slot = t && colorSlot(t);
  if (!slot) return undefined;
  const ref = `{${target}}`;
  if (mode === undefined || t.valuePath.length !== 1 || t.valuePath[0] !== '$value') return { fileId: t.fileId, path: slot.path, value: ref };
  const modes = modeValues(t.extensions);
  const modePath = modes?.path ?? ['$extensions', 'mode'];
  // A border's color part: this mode's entry is the whole border, with the color changed.
  const part = slot.path.slice(t.keyPath.length + 1);
  const value = part.length && t.rawValue && typeof t.rawValue === 'object' ? { ...(t.rawValue as Record<string, unknown>), [part[0]!]: ref } : ref;
  // Written as the token's other entries are: as a token of its own (`{ "$value": … }`) where they are, keeping what the entry already says.
  const isEntry = (e: unknown): e is Record<string, unknown> => !!e && typeof e === 'object' && !Array.isArray(e) && ('$value' in e || Object.keys(e).every((k) => k === 'alpha' || k.startsWith('$')));
  const mine = modes?.values[mode];
  const asToken = isEntry(mine) || Object.values(modes?.values ?? {}).some(isEntry);
  return { fileId: t.fileId, path: [...t.keyPath, ...modePath, mode], value: asToken ? { ...(isEntry(mine) ? mine : {}), $value: value } : value };
}

const colorOf = (model: Model, id: string) => tokenColor(model.tokens.get(id), model.settings.acceptLegacy);

/** Check a foreground on a background for a pair of `kind`. */
export function checkColors(fg: ColorInfo, bg: ColorInfo, kind: PairKind, targets: readonly ContrastTarget[], level: ContrastLevel = 'standard'): PairCheck {
  const shown = over(fg, bg);
  const levels = requiredLevels(kind, targets, level);
  const values: Partial<Record<Metric, number>> = {};
  for (const m of new Set(levels.map((l) => l.metric))) values[m] = contrast(shown, bg, m);
  const results = levels.map((level) => ({ level, value: values[level.metric]!, pass: values[level.metric]! >= level.threshold }));
  return { fg, bg, shown, values, results, pass: results.every((r) => r.pass) };
}

/**
 * What backgrounds are drawn on: the page (its token id), and the parent
 * component backgrounds nested components sit on (see parentBackgrounds).
 */
export type Beneath = string | { page?: string; parents: ReadonlyMap<string, string>; offPage?: ReadonlySet<string>; /** Whether a surface is one the background's description names, where it names any. */ described?: (id: string) => ((surface: string) => boolean) | undefined; surfaces?: (id: string) => Surfaces };

/**
 * Check a pair in one model (theme), as seen with `vision`. Undefined when
 * either token is missing or not a color there. A translucent background is
 * blended over what is `beneath` it, as a screen shows it.
 */
export function checkPair(pair: Pair, model: Model, targets: readonly ContrastTarget[], vision: Vision = 'normal', level: ContrastLevel = 'standard', beneath?: Beneath): PairCheck | undefined {
  const fg = colorOf(model, pair.fg);
  const raw = colorOf(model, pair.bg);
  if (!fg || !raw) return undefined;
  // A pair DTsanity shows is taken as in use, so it is always measured: a foreground the same color as
  // its background, or fully transparent, is 1:1 there and fails. (A foreground transparent in every
  // theme is no foreground at all: see pairsOf.) A border is the exception: fully transparent, it draws
  // no edge in that theme (a borderless button there), and WCAG asks contrast only of an edge that is
  // drawn. A fully transparent background shows what is beneath it, as a translucent one does, below.
  if (fg.oklch.alpha === 0 && glyphOf(pair) === 'border') return undefined;
  const page = typeof beneath === 'object' ? beneath.page : beneath;
  const parentOf = (id: string) => (typeof beneath === 'object' ? beneath.parents.get(id) : undefined);
  // The page is beneath a background not nested in another, unless its name or description puts it elsewhere (see offPage).
  // Where the set has no page background that is opaque here, the plainest surface that is stands for it.
  const surfaceOf = (id: string) => {
    const solid = (s: string) => s !== id && (colorOf(model, s)?.oklch.alpha ?? 0) >= 1;
    if (page && solid(page)) return page;
    return (typeof beneath === 'object' ? beneath.surfaces?.(id).plain.find(solid) : undefined) ?? page;
  };
  const below = (id: string) => parentOf(id) ?? (typeof beneath === 'object' && beneath.offPage?.has(id) ? undefined : surfaceOf(id));
  // The opaque color a token shows as: itself, or itself blended over what is beneath it, down to the page.
  const opaque = (id: string, seen: Set<string>): ColorInfo | undefined => {
    const c = colorOf(model, id);
    if (!c || c.oklch.alpha >= 1) return c && c.oklch.alpha >= 1 ? c : undefined;
    const next = below(id);
    if (!next || seen.has(next)) return undefined;
    const u = opaque(next, seen.add(next));
    return u ? over(c, u) : undefined;
  };
  if (raw.oklch.alpha >= 1) return checkColors(simulate(fg, vision), simulate(raw, vision), pair.kind, targets, level);
  // A translucent background shows what is beneath it through it: measure the blend, as a screen shows it. The page has
  // more than one surface (a raised card, a subtle section), and nothing says which one this is on: it has to hold on
  // each, so the one where it holds least is reported. A nested component has one place: its parent.
  const next = below(pair.bg);
  const first = next && next !== pair.bg ? opaque(next, new Set([pair.bg, next])) : undefined;
  // With nothing known beneath it, a background seen through has no color to measure against: as written, it would
  // count as solid.
  if (!first) return raw.oklch.alpha === 0 || typeof beneath === 'object' ? undefined : checkColors(simulate(fg, vision), simulate(raw, vision), pair.kind, targets, level);
  const parent = parentOf(pair.bg);
  const described = typeof beneath === 'object' ? beneath.described?.(pair.bg) : undefined;
  const places = [{ id: next!, color: first }];
  if (!parent && typeof beneath === 'object')
    for (const id of beneath.surfaces?.(pair.bg).all ?? []) {
      const c = id === next ? undefined : colorOf(model, id);
      if (c && c.oklch.alpha >= 1 && contrast(c, first, 'wcag') < surfaceLimit(id)) places.push({ id, color: c });
    }
  const named = described ? places.filter((x) => described(x.id)) : [];
  let worst: PairCheck | undefined;
  let least = Infinity;
  for (const { id, color } of named.length ? named : places) {
    const check = checkColors(simulate(fg, vision), simulate(over(raw, color), vision), pair.kind, targets, level);
    const margin = Math.min(...check.results.map((r) => r.value / r.level.threshold));
    if (worst && !(margin < least)) continue;
    least = margin;
    worst = { ...check, under: { bg: raw, page: color, ...(parent ? { parent } : id !== page ? { surface: id } : {}) } };
  }
  return worst;
}

export interface AliasCandidate {
  id: string;
  info: ColorInfo;
}

/**
 * Tokens `id` can be pointed at, grouped by tier and parent group: the tiers
 * its own tier may reference (semantic: base and semantic; component:
 * semantic and base), leaving out itself and any token that already leads
 * back to it, which would make a loop. Without `id`, base colors only.
 */
export function aliasCandidates(model: Model, id?: string): { label: string; tokens: AliasCandidate[] }[] {
  const tiers = tiersOf(model);
  const names = tierNames(model);
  // A token read as base (a raw value) may still be pointed at a base color: that is how a raw value becomes a reference.
  const from = id ? PICK_FROM[tiers.get(id) ?? 'semantic'] : [];
  const allowed: readonly Tier[] = from.length ? from : ['base'];
  const loops = id ? leadsTo(model, id) : new Set<string>();
  const groups = new Map<string, AliasCandidate[]>();
  const tokens = [...model.tokens.values()].sort((a, b) => allowed.indexOf(tiers.get(a.id)!) - allowed.indexOf(tiers.get(b.id)!) || a.order - b.order);
  for (const t of tokens) {
    const tier = tiers.get(t.id)!;
    if (t.type !== 'color' || !allowed.includes(tier) || t.id === id || loops.has(t.id)) continue;
    const info = tokenColor(t, model.settings.acceptLegacy);
    if (!info) continue;
    const label = [names[tier], t.path.slice(0, -1).join('.') || 'top level'].filter(Boolean).join(' · ');
    groups.set(label, [...(groups.get(label) ?? []), { id: t.id, info }]);
  }
  return [...groups].map(([label, tokens]) => ({ label, tokens }));
}

/** How many base tokens a raw value is offered first, above the full list. */
export const CLOSEST = 2;

/**
 * The base colors closest to a raw value, for the top of its menu: the
 * nearest ones in hue and lightness, then the most accessible of them first.
 * Only those near enough to pass for it; with none, nothing is offered.
 * A set whose base colors can't be told apart offers the nearest of any.
 * `fits` says how a candidate does where it is used: whether it passes, and
 * its contrast. Between two that pass, the closer color comes first, as it
 * changes the look least; between two that fail, the higher contrast.
 */
export function closestBase(model: Model, candidates: readonly AliasCandidate[], to: ColorInfo, fits: (c: AliasCandidate) => { pass: boolean; value: number } | undefined): AliasCandidate[] {
  const tiers = tiersOf(model);
  const base = candidates.filter((c) => tiers.get(c.id) === 'base');
  return (base.length ? base : candidates)
    .filter((c) => stands(c.info, to))
    .map((c) => ({ c, d: likeness(c.info, to), fit: fits(c) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, CLOSEST)
    .sort((a, b) => Number(b.fit?.pass ?? false) - Number(a.fit?.pass ?? false) || (a.fit?.pass || !a.fit || !b.fit ? a.d - b.d : b.fit.value - a.fit.value || a.d - b.d))
    .map(({ c }) => c);
}

/** Tokens whose references lead to `id`, directly or through others. */
export function leadsTo(model: Model, id: string): Set<string> {
  const back = new Map<string, string[]>();
  for (const t of model.tokens.values()) for (const r of [...t.refs, ...(t.computedFrom ?? [])]) back.set(r, [...(back.get(r) ?? []), t.id]);
  const found = new Set<string>();
  const queue = [id];
  while (queue.length) for (const from of back.get(queue.pop()!) ?? []) if (!found.has(from)) found.add(from), queue.push(from);
  return found;
}

/**
 * The edit that points an alias token at `target` instead, in the file and
 * mode it is read from in this model. The reference changes; no value is written.
 * Undefined when the token is not an alias here.
 */
export function realias(model: Model, id: string, target: string): Edit | undefined {
  const t = model.tokens.get(id);
  const ref = t && colorRef(t);
  return ref ? { fileId: t.fileId, path: ref.path, value: `{${target}}` } : undefined;
}

/** Tokens with a color across `models` (every theme): color tokens and composite borders, in source order. */
/**
 * Color tokens whose own description says they are a background or fill
 * (“Background color for the selected option”), for names whose words read
 * otherwise (`content-switcher-selected`, where “content” names the component).
 */
export function describedBackgrounds(models: readonly Model[]): Set<string> {
  const out = new Set<string>();
  for (const m of models) for (const t of m.tokens.values()) if (t.description && /^\s*(the\s+)?(background|fill)\b/i.test(t.description)) out.add(t.id);
  return out;
}

export function colorTokenIds(models: readonly Model[]): string[] {
  const seen = new Map<string, number>();
  for (const m of models) for (const t of m.tokens.values()) if ((t.type === 'color' || t.type === 'border') && !seen.has(t.id) && tokenColor(t, m.settings.acceptLegacy)) seen.set(t.id, t.order);
  return [...seen].sort((a, b) => a[1] - b[1]).map(([id]) => id);
}
