import { DEFAULT_SETTINGS } from '../model/defaults';
import type { Settings } from '../model/types';
import { acceptsLegacy, cleanPolicy, withLegacy } from '../policy/rules';
import { CONFIG_KEYS, CONFIG_NAME } from '../model/format';
import { levelFromName, levelName } from '../contrast/levels';

export { DEFAULT_SETTINGS };

/**
 * Preferences persist in localStorage so they survive reloads. They hold
 * only preferences, never token data. Storage can be unavailable (private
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
    return settingsFrom(JSON.parse(raw));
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
    policy: withLegacy(policy, acceptLegacy),
  };
}

/** Fixed colors as a configuration file gives them: name to color. One that can't be read as a color stays, so the check can say so. */
function fixedFrom(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return Object.fromEntries(Object.entries(raw).map(([name, color]) => [name, typeof color === 'string' ? color : JSON.stringify(color)]));
}

export function saveSettings(s: Settings) {
  try {
    // Fixed colors are one token set's, not a preference: they stay out of the browser's storage.
    const { fixedColors: _, ...preferences } = s;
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
  return `${JSON.stringify({ contrast: target, contrastLevel: levelName(target, s.contrastLevel), cvdDistance: s.cvdDistance, acceptLegacy: s.acceptLegacy, gamut: s.gamut, colorFormat: s.colorFormat, ...(Object.keys(s.fixedColors).length ? { fixedColors: s.fixedColors } : {}), policy: s.policy }, null, 2)}\n`;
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
    return !!raw && typeof raw === 'object' && !Array.isArray(raw) && Object.keys(raw).length > 0 && Object.keys(raw).every((k) => CONFIG_KEYS.has(k));
  } catch {
    return false;
  }
}
