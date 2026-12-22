import { DEFAULT_SETTINGS } from '../model/defaults';
import type { ListedPair, Settings } from '../model/types';
import { acceptsLegacy, cleanPolicy, withLegacy } from '../policy/rules';
import { CONFIG_KEYS, CONFIG_NAME } from '../model/format';
import { levelFromName, levelName } from '../contrast/levels';

export { DEFAULT_SETTINGS };

/**
 * Preferences persist in localStorage so they survive reloads. They hold
 * only preferences, never token data. What is checked isn't one of them:
 * every page load starts with every check at its own level, unless a
 * configuration file loaded with the tokens says otherwise. Storage can be unavailable (private
 * windows, file://, blocked site data), so every access is guarded.
 */

const KEY = 'dtsanity:settings:v1';
/** Settings saved before the rename to DTsanity, read when there are none under the new key. */
const OLD_KEY = 'tokens-tester:settings:v1';

const oneOf = <T extends string>(v: unknown, options: readonly T[], fallback: T): T => (options.includes(v as T) ? (v as T) : fallback);

/** The browser's storage, on a page only: the offline check runs where there is none (and Node warns on touching it). */
const storage = (): Storage | undefined => (typeof document === 'undefined' ? undefined : localStorage);

export function loadSettings(): Settings {
  try {
    const raw = storage()?.getItem(KEY) ?? storage()?.getItem(OLD_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    // Levels and legacy formats saved by earlier versions are left behind.
    const { policy: _, acceptLegacy: __, ...preferences } = JSON.parse(raw) as Record<string, unknown>;
    return settingsFrom(preferences);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

/**
 * Settings from plain data, as saved in this browser or written in a
 * configuration file (dtsanity.config.json): what it gives, checked;
 * the defaults for the rest. `contrast` may be one target or a list.
 */
export function settingsFrom(raw: unknown): Settings {
  const parsed = (raw && typeof raw === 'object' ? raw : {}) as Partial<Omit<Settings, 'contrast'>> & { contrast?: unknown };
  if (typeof parsed.contrast === 'string') parsed.contrast = [parsed.contrast];
  // Legacy formats are accepted when the setting says so (as saved before it moved into What to check) or their check is off.
  const policy = cleanPolicy(parsed.policy);
  const acceptLegacy = (typeof parsed.acceptLegacy === 'boolean' ? parsed.acceptLegacy : DEFAULT_SETTINGS.acceptLegacy) || acceptsLegacy(policy);
  // The level is written as its method names it ("AA", "Lc 75"), and so names the method too.
  const named = levelFromName(parsed.contrastLevel);
  return {
    acceptLegacy,
    colorFormat: oneOf(parsed.colorFormat, ['oklch', 'hex', 'rgb'] as const, DEFAULT_SETTINGS.colorFormat),
    gamut: oneOf(parsed.gamut, ['srgb', 'p3'] as const, DEFAULT_SETTINGS.gamut),
    // One target at a time; preferences saved when several could be on keep the first of them.
    // WCAG AA and AAA were separate targets once; both are now the one WCAG 2.2 target, and AAA its stricter level.
    contrast: [
      named?.target ??
        oneOf(Array.isArray(parsed.contrast) ? String(parsed.contrast[0]).replace(/^wcag-aa?a$/, 'wcag') : undefined, ['wcag', 'apca'] as const, DEFAULT_SETTINGS.contrast[0]!),
    ],
    contrastLevel: named?.level ?? (Array.isArray(parsed.contrast) && parsed.contrast[0] === 'wcag-aaa' ? 'enhanced' : DEFAULT_SETTINGS.contrastLevel),
    cvdDistance:
      typeof parsed.cvdDistance === 'number' && parsed.cvdDistance > 0 && parsed.cvdDistance <= 1 ? parsed.cvdDistance : DEFAULT_SETTINGS.cvdDistance,
    fixedColors: fixedFrom(parsed.fixedColors),
    pairs: pairsFrom(parsed.pairs),
    policy: withLegacy(policy, acceptLegacy),
  };
}

/** Fixed colors as a configuration file gives them: name to color. One that can't be read as a color stays, so the check can say so. */
function fixedFrom(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return Object.fromEntries(Object.entries(raw).map(([name, color]) => [name, typeof color === 'string' ? color : JSON.stringify(color)]));
}

/**
 * Pairs as a configuration file lists them: `{ "foreground": "text.negative", "background": ["fill.brand", "fill.danger"], "use": "text" }`,
 * one background or several. An entry that can't be read stays, as written, so the check can say so.
 */
function pairsFrom(raw: unknown): ListedPair[] {
  if (raw === undefined || raw === null) return [];
  const isName = (x: unknown): x is string => typeof x === 'string' && !!x.trim();
  // A reference in braces is how a token is named in a file: "{text.negative}" is text.negative.
  const name = (x: string) => x.trim().replace(/^\{(.+)\}$/, '$1');
  const unread = (x: unknown): ListedPair[] => [{ unread: (JSON.stringify(x) ?? String(x)).slice(0, 120) }];
  if (!Array.isArray(raw)) return unread(raw);
  const out = new Map<string, ListedPair>();
  for (const x of raw as unknown[]) {
    const e = (x && typeof x === 'object' ? x : {}) as { foreground?: unknown; background?: unknown; use?: unknown; fg?: unknown; bg?: unknown; kind?: unknown; unread?: unknown };
    // As kept in the settings themselves, when one file's settings are read over them.
    if (isName(e.unread)) out.set(e.unread, { unread: e.unread });
    else {
      const fg = e.foreground ?? e.fg;
      const bg = e.background ?? e.bg;
      const use = e.use ?? e.kind;
      const bgs = Array.isArray(bg) ? (bg as unknown[]) : [bg];
      if (!isName(fg) || !bgs.length || !bgs.every(isName) || !(use === undefined || use === 'text' || use === 'ui')) for (const u of unread(x)) out.set(JSON.stringify(u), u);
      else for (const b of bgs) out.set(`${name(fg)}|${name(b)}`, { fg: name(fg), bg: name(b), ...(use ? { kind: use } : {}) });
    }
  }
  return [...out.values()];
}

/** The pairs as a configuration file writes them: one entry per foreground and use. */
function pairsText(pairs: readonly ListedPair[]): unknown[] {
  const by = new Map<string, { foreground: string; background: string[]; use?: string }>();
  for (const p of pairs) {
    if ('unread' in p) continue;
    const e = by.get(`${p.fg}|${p.kind ?? ''}`) ?? { foreground: p.fg, background: [], ...(p.kind ? { use: p.kind } : {}) };
    e.background.push(p.bg);
    by.set(`${p.fg}|${p.kind ?? ''}`, e);
  }
  return [...by.values()].map((e) => ({ ...e, background: e.background.length === 1 ? e.background[0]! : e.background }));
}

/** Whether a file is a list of pairs and nothing else: `{ "pairs": [ … ] }`, whatever it is called. It adds to the configuration file, if there is one. */
export function isPairList(f: { text: string }): boolean {
  try {
    const raw = JSON.parse(f.text) as unknown;
    return !!raw && typeof raw === 'object' && !Array.isArray(raw) && Object.keys(raw).length === 1 && Array.isArray((raw as { pairs?: unknown }).pairs);
  } catch {
    return false;
  }
}

/** The settings with the pairs of `lists` (see isPairList) added to their own. */
export function withPairLists(s: Settings, lists: readonly { text: string }[]): Settings {
  return { ...s, pairs: pairsFrom([...s.pairs, ...lists.flatMap((f) => (JSON.parse(f.text) as { pairs: unknown[] }).pairs)]) };
}

/** What `files` list about the token set itself (its fixed colors and pairs), read again over the settings, which otherwise stay. */
export function withSetLists(s: Settings, files: readonly { name: string; text: string }[]): Settings {
  const configs = files.filter(isConfigSource);
  const lists = configs.filter(isPairList);
  const config = configs.filter((f) => !lists.includes(f)).at(-1);
  const stated = config && settingsFromConfig(config.text, s);
  return withPairLists({ ...s, fixedColors: stated?.fixedColors ?? {}, pairs: stated?.pairs ?? [] }, lists);
}

let kept = true;
/** Settings changed from now on last for this page only, and leave the browser's saved ones as they are. */
export const keepSettingsHere = () => void (kept = false);

export function saveSettings(s: Settings) {
  if (!kept) return;
  try {
    // Fixed colors and listed pairs are one token set's, not a preference: they stay out of the browser's storage.
    // So do the checks' levels and legacy formats (the legacy check's switch): every load starts with every check on.
    const { fixedColors: _, pairs: __, policy: ___, acceptLegacy: ____, ...preferences } = s;
    storage()?.setItem(KEY, JSON.stringify(preferences));
  } catch {
    /* storage unavailable: settings last for this session only */
  }
}

/** The configuration file's name: the offline check finds it in the folder it checks, and the page reads it when loaded with the tokens. */
export const CONFIG_FILE = 'dtsanity.config.json';

/**
 * The settings as a configuration file, in the shape the offline check and the
 * page read: one contrast target and its level, and only the checks whose level was changed.
 */
export function configText(s: Settings): string {
  const target = s.contrast[0] ?? DEFAULT_SETTINGS.contrast[0]!;
  return `${JSON.stringify({ contrast: target, contrastLevel: levelName(target, s.contrastLevel), cvdDistance: s.cvdDistance, acceptLegacy: s.acceptLegacy, gamut: s.gamut, colorFormat: s.colorFormat, ...(Object.keys(s.fixedColors).length ? { fixedColors: s.fixedColors } : {}), ...(s.pairs.length ? { pairs: pairsText(s.pairs) } : {}), policy: s.policy }, null, 2)}\n`;
}

/**
 * The settings a configuration file gives, over `current`: what it states wins, the rest stays.
 * Undefined when the text isn't a JSON object.
 */
export function settingsFromConfig(text: string, current: Settings): Settings | undefined {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  return settingsFrom({ ...current, ...(raw as Record<string, unknown>) });
}

/**
 * Whether a file is a configuration file, before it is read as tokens: named like one, or a JSON
 * object holding only its settings, whatever it is called (a browser saves a second download as
 * `dtsanity.config (1).json`).
 */
export function isConfigSource(f: { name: string; text: string }): boolean {
  if (CONFIG_NAME.test(f.name)) return true;
  try {
    const raw = JSON.parse(f.text) as unknown;
    return !!raw && typeof raw === 'object' && !Array.isArray(raw) && Object.keys(raw).length > 0 && Object.entries(raw).every(([k, v]) => CONFIG_KEYS.has(k) && (k !== 'pairs' || Array.isArray(v)));
  } catch {
    return false;
  }
}
