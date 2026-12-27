import type { Modifier } from '../color/modify';
import type { DuplicateKey, JDoc, JPath, Pos } from '../json/cst';
import type { Level } from '../policy/rules';

export type FileFormat = 'dtcg' | 'legacy' | 'unknown';
export type LegacyKind = 'tokens-studio' | 'style-dictionary';

/** User preferences. Persisted locally; never contains token data. */
/** A pair listed in the settings: its tokens and, where given, what the foreground is used as. Or an entry that can't be read, as written. */
export type ListedPair = { fg: string; bg: string; kind?: 'text' | 'ui' } | { unread: string };

export interface Settings {
  /** Accept Tokens Studio / Style Dictionary v3 files by converting them to DTCG. */
  acceptLegacy: boolean;
  /** How colors are written on screen. */
  colorFormat: 'oklch' | 'hex' | 'rgb';
  /** Target gamut: colors outside it are flagged. */
  gamut: 'srgb' | 'p3';
  /** Contrast compliance targets checked in the palette view. */
  contrast: ('wcag' | 'apca')[];
  /**
   * The contrast every theme must meet: standard (WCAG AA, APCA Lc 60 text) or enhanced (WCAG AAA,
   * APCA Lc 75 text). A theme can be raised above it on its own (Theme.contrast), never lowered.
   */
  contrastLevel: 'standard' | 'enhanced';
  /** The smallest OKLab difference at which sibling colors (danger, success…) count as told apart. */
  cvdDistance: number;
  /** Colors that must stay among the tokens holding values (a brand color, for one): name to CSS color. They belong to a token set, so they are never kept in the browser. */
  fixedColors: Record<string, string>;
  /** Foregrounds and backgrounds used together whatever their names say, as listed in a configuration file. Like fixedColors, one token set's: never kept in the browser. */
  pairs: readonly ListedPair[];
  /** Severity policy: rules whose level the user changed from the default (see policy/rules.ts). */
  policy: Record<string, Level>;
}

/** One change to a document. */
export type Edit = { fileId: string; path: JPath } & ({ value: unknown } | { delete: true } | { rename: string });

/** A note from converting a legacy file, e.g. a value that has no DTCG equivalent. */
export interface ConversionNote {
  keyPath: string[];
  message: string;
}

/** A loaded tokens file. `text` is the original input; `doc` reflects edits. */
export interface SourceFile {
  id: string;
  name: string;
  /** Where it came from: a file, a link, or text pasted on the page. */
  origin: 'file' | 'url' | 'paste';
  url?: string;
  /** Re-readable handle (Chromium File System Access API), used by Reload. */
  handle?: FileSystemFileHandle;
  /** The picked or dropped File, re-read by Reload when there is no handle. */
  blob?: File;
  /** The file as loaded (for reload comparisons). */
  text: string;
  /** The document as first prepared: equal to `text` for DTCG, the converted document for legacy files. Edits are measured against it. */
  baseText: string;
  doc: JDoc;
  duplicates: DuplicateKey[];
  /** Format of the file as loaded. */
  format: FileFormat;
  /** Read as JSON5 (which covers JSONC): a .json5 or .jsonc file, or a .json file that isn't strict JSON. Saved in its own syntax. */
  syntax?: 'json5';
  /** Set for legacy files; `converted` tells whether `doc` holds the DTCG conversion. */
  legacyKind?: LegacyKind;
  converted?: boolean;
  conversionNotes?: ConversionNote[];
}

export type Severity = 'alert' | 'warning' | 'info';

export type Category = 'format' | 'structure' | 'types' | 'values' | 'references' | 'metadata';

/** A suggested fix: document edits (undoable), or a settings change. */
export type Fix = {
  label: string;
  /** Short before/after text shown before applying. */
  preview?: { before: string; after: string };
} & ({ edits: Edit[] } | { setting: Partial<Settings> });

export interface Issue {
  severity: Severity;
  category: Category;
  /** Stable machine-readable rule id, e.g. "unresolved-reference". */
  code: string;
  message: string;
  fix?: Fix;
  fileId?: string;
  /** Token or group id the issue is about. */
  target?: string;
  /** Location of the token or group inside its file, for fixes. */
  keyPath?: string[];
  pos?: Pos;
  /** In the all-themes view: the themes this issue occurs in, when not all of them. */
  themes?: string[];
}

export type Resolution = 'ok' | 'broken';

export interface Token {
  /** Dot-joined path, the same string used inside `{alias}` references. */
  id: string;
  path: string[];
  fileId: string;
  /** Location of the token object inside its file. */
  keyPath: string[];
  /** `$type` written on the token itself. */
  declaredType?: string;
  /** `$type` inherited from the closest ancestor group that sets one. */
  inheritedType?: string;
  /** Final type: declared, inherited, or taken from the alias target. */
  type?: string;
  /** `$value` as written (or, in a mode theme, the mode's value). */
  rawValue: unknown;
  /** The unit written beside the value, as `$unit` or `unit`, neither of which DTCG has; null where it says there is none. */
  unit?: string | null;
  /** Where `rawValue` sits inside the token object: ["$value"], or a mode entry under `$extensions`. */
  valuePath: string[];
  /** In a mode theme: the alpha the mode's entry gives the color it resolves to (Primer's `{ $value, alpha }`). */
  modeAlpha?: number;
  /** `$value` with every reference replaced; undefined when resolution failed. */
  value?: unknown;
  /** Set when the whole value is a reference to another token. */
  aliasOf?: string;
  /** Every token this one references directly, in order of appearance. */
  refs: string[];
  /**
   * The tokens a color written as a formula is calculated from (`hsla({brand.h}, {brand.s}, {brand.l} - 5%, 1)`), read
   * with legacy formats only. Not among `refs`: the formula takes parts of the color from them, it doesn't point at them.
   */
  computedFrom?: string[];
  /** The Tokens Studio modifier `value` has been through, read with legacy formats only. */
  modifier?: Modifier;
  resolution: Resolution;
  description?: string;
  extensions?: Record<string, unknown>;
  deprecated?: boolean | string;
  /** Global source order across files, for stable display. */
  order: number;
  pos?: Pos;
  /** Set on tokens copied into a group by `$extends`; such tokens are not written on export. */
  extendedFrom?: string;
}

export interface Group {
  id: string;
  path: string[];
  fileId: string;
  keyPath: string[];
  type?: string;
  description?: string;
  extensions?: Record<string, unknown>;
  deprecated?: boolean | string;
  /** Raw `$extends` reference. */
  extends?: string;
  pos?: Pos;
}

/**
 * What a theme reads: which Tokens Studio sets per file (all when absent),
 * and which `$extensions` mode supplies values (the plain `$value` when absent).
 * Which files a theme includes is decided before building.
 */
export interface ThemeScope {
  sets?: Readonly<Record<string, readonly string[]>>;
  mode?: string;
  /** Modes `mode` builds on, applied in order where a token has no value for `mode` (Primer: dark, then dark-high-contrast). */
  modeFallback?: readonly string[];
  /** Files laid over the others on purpose (a theme variant such as `dark.high-contrast`): their tokens replace earlier ones without a warning. */
  overlays?: readonly string[];
}

export interface Model {
  files: SourceFile[];
  settings: Settings;
  tokens: Map<string, Token>;
  groups: Group[];
  issues: Issue[];
}
