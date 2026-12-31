import type { Category, Severity } from '../model/types';
import type { FlagKind } from '../palette/checks';

/**
 * Tooltip wording for every indicator, in one place so the explanations stay
 * consistent. Only fixed text lives here, never token names or values.
 */

export const TIP = {
  // Navigation
  navFiles: 'Load files and save copies',
  policy: 'Choose what to check, and how it reports',
  compare: 'See this view with your tokens as they were loaded, beside how they are now',
  compareWith: (label: string) => `See this view with your tokens as they were in ${label}, beside how they are now`,
  nothingDifferent: 'Every token comes out the same as before. Only how the values are written changed.',
  handBack: 'Give the agent your version. Your files stay as they are until you approve it',
  reviewKeep: 'Keep the agent’s value',
  reviewBack: 'Put back the value it had before the agent’s change. Themes that share this value change with it',
  reviewAdjust: 'Pick another value yourself',
  reviewThrough: 'This token follows another one, whose value changed. Your choice is made there, and changes every token that follows it',
  onlyChanges: 'Leave out everything that comes out the same as before',
  policyReset: 'Set every rule back to its built-in level',
  policySave: 'Download these settings as dtsanity.config.json. Keep it beside your tokens: the offline check uses it, and this page applies it when it is loaded with them',
  policyBack: 'Back to where you were',
  navThemes: 'Which files each theme reads',
  navIssues: 'Problems found, with suggested fixes',
  navColors: 'Color scales and curve editor',
  navSemantic: 'Color pairs and their contrast',
  navComponents: 'Component color pairs and their contrast',
  navTokens: 'Every token and its value',
  themePick: 'Show one theme, or all combined',

  // Semantic pairs
  pairKind: 'Text and UI parts have different minimums',
  pairFailText: 'Text pairs below the required contrast',
  pairFailUi: 'UI pairs below the required contrast',
  pairMissing: 'One of the two tokens is not in this theme',
  pairAdded: 'A pair you added',
  pairListed: 'A pair listed in your settings',
  pairRemove: 'Stop checking this pair',
  visionPick: 'Preview with this color vision',
  pairFixHere: 'Pick another token in this theme',
  pairOwnValue: 'Raw value: pick a token to reference',
  pairCalculated: 'Calculated from other tokens: picking a token here replaces the formula',
  pairRealiasFile: 'The file this reference is written in',
  pairFailCvd: 'Pairs that fail only with color blindness',
  pairCvdMiss: 'Fails only with these vision types',
  siblingsFail: 'Status colors that look too alike',
  cvdDistance: 'Smallest difference between status colors',
  rolesEdge: 'Drag to make this column wider or narrower; double-click to fit the names',
  realias: 'Point this token at another one',

  // Typography styles
  typefaceLoad: 'Your browser then asks fonts.bunny.net for these typefaces by name, now and on later visits. Nothing else from your files is sent',
  typefaceStop: 'Go back to the fallbacks, and ask for no typeface again',
  typePart: 'Pick another token for this part',
  typeExtended: 'Copied by $extends; change it there',
  typeOwnValue: 'Raw value instead of a reference',
  typeBroken: 'References a missing or broken token',
  typeMode: 'The mode the scale shows',
  typeStyleAlerts: 'Styles with problems',
  typeRowAlerts: 'Has alerts: expand for details',
  typeInherited: 'Comes from the style this one aliases',
  typeExpand: 'Show this style’s tokens and alerts',
  typeRange: {
    same: 'These styles look exactly the same',
    close: 'These sizes are too close to tell apart',
    small: 'Small text is hard to read',
  },
  pairBorderAlias: 'Alias: change its color at the source',
  pairsReset: 'Forget your changes to the pairs',

  // Files
  unchanged: 'Same as the file you loaded',
  unchangedConverted: 'No edits since the file was converted',
  edited: 'Has changes you haven’t downloaded',
  fileMeta: 'File format and number of tokens',
  download: 'Download with your changes',
  downloadDtcg: 'Download as DTCG, with your changes',
  downloadLegacy: 'Download in its original format',
  remove: 'Stop checking this file',
  undoNone: 'Nothing to undo',
  redoNone: 'Nothing to redo',
  downloadAll: 'Download all files as DTCG',
  downloadUpdated: 'Save an updated tokens set version',
  downloadUpdatedNone: 'Available after you change a token here',
  copyScopedPrompt: 'Copy these findings as a prompt',
  copyFixPrompt: 'Copy all findings as a prompt for your agent. With DTsanity installed in your project, it can also check its own work',
  clearAll: 'Remove every loaded file and start over',

  // Issues
  reload: 'Read the files again and re-check',
  themeCombo: 'Checked with each other group’s first theme',
  themeContrast: 'Contrast level this theme must meet: raise it for a high-contrast theme',
  wcagGrade: 'The WCAG 2.2 level reached: text AAA 7, AA 4.5; icons and borders AA 3. Text is taken as normal size',
  themeContrastAll: 'Every theme meets the stricter level, set under Contrast',
  dropzone: 'JSON, JSON5, JSONC or .tokens, or folders',
  addMoreFiles: 'Add or remove files',
  closeDialog: 'Close without changes (Esc)',
  filesSave: 'Keep these files and re-check',
  filesCancel: 'Close without changes',
  fixAll: 'Apply all these fixes (one undo)',
  fix: 'Apply this suggested fix. You can undo it.',
  fixBefore: 'The value as it is now',
  fixAfter: 'The value after the fix',
  where: 'File, line and column where the problem is',
  themeTag: 'Happens only in these themes',
  groupCount: 'Number of issues in this group',
  clusterFixable: 'Fixed in one click, with undo',
  clusterManual: 'Needs your decision',

  // Themes
  themeErrors: 'DTCG alerts in this theme',
  themeFile: 'Checked: this theme reads the file',
  themeMode: 'The $extensions mode this theme reads',
  themeSets: 'Token sets this theme enables',
  removeTheme: 'Remove this theme. The files stay loaded.',

  // Tokens
  deprecated: 'Deprecated: valid, but being phased out',
  extendedFrom: 'Inherited through $extends',
  noType: 'No $type, so its value can’t be checked',
  alias: 'References another token',
  unresolved: 'Reference is missing or loops',
  notInTheme: 'This theme does not define this token',
  colValue: 'The value as written in the file',
  colResolved: 'The final value after following every reference',

  // Palettes
  paletteMeta: 'Number of steps and lightness order',
  notBase: 'Leave this palette out of the checks',
  treatAsBase: 'Include this palette in the checks',
  collapseRow: 'Collapse this palette',
  expandRow: 'Expand this palette',
  formats: {
    oklch: 'Show colors as OKLCH',
    hex: 'Show colors as hex (≈ outside sRGB)',
    rgb: 'Show colors as RGB (≈ outside sRGB)',
  },
  gamut: 'The color space your product targets',
  step: 'Step name',
  unitName: 'Step name',
  pinUnit: 'Pin or unpin this step’s color',
  copyUnit: 'Click to copy the token’s name and value',
  gamutP3: 'Needs a wide-gamut (P3) screen',
  gamutOut: 'No common screen can show this color',
  approx: '≈ Nearest match in this format',
  value: 'The color value, in the format chosen above',
  l: 'Lightness: 0 black, 100 white',
  c: 'Chroma: 0 is gray, higher is stronger',
  h: 'Hue angle, in degrees',
  gamutOutSrgb: 'Outside sRGB: shown approximately',
  delta: {
    l: 'Lightness change from the step before',
    c: 'Chroma change from the step before',
    h: 'Hue change from the step before',
  },
  curveFor: {
    l: 'Edit the lightness curve',
    c: 'Edit the chroma curve',
    h: 'Edit the hue curve',
  },

  // Contrast
  targets: {
    'wcag:standard': 'WCAG 2.2 AA: text 4.5, icons and borders 3',
    'wcag:enhanced': 'WCAG 2.2 AAA: text 7; icons and borders stay at 3, WCAG has no AAA for them',
    'apca:standard': 'APCA: text Lc 60, icons and borders Lc 45',
    'apca:enhanced': 'APCA: text Lc 75, icons and borders Lc 60',
  } as Record<string, string>,
  endPicker: 'The neutral that bounds every row',
  rangeOn: 'Where each contrast level starts to pass',
  pastEnds: 'Left out: past the light or dark end',
  missingStep: 'Other palettes have this step',
  previewRow: 'Preview of an unapplied curve edit',
  stepDistance: 'Steps apart needed to be readable',
  nearest: 'The closest step that passes this level',
} as const;

/** Curve editor controls. */
export const CURVE_TIP = {
  anchor: 'Click a step to pin it, drag to move',
  pin: 'Pin or unpin this step’s color',
  anchorPinned: 'The pinned step’s values',
  anchorNone: 'Click a step above to pin it',
  anchorEnd: 'Row end: its values are read-only here',
  anchorL: 'Lightness: 0 black, 100 white',
  anchorC: 'Chroma: 0 is gray, higher is stronger',
  anchorH: 'Hue angle, in degrees',
  presets: {
    Current: 'Fit the curve to the palette’s current values',
    Linear: 'Straight lines through the anchor',
    Ease: 'A smooth curve through the anchor',
    Bell: 'Strongest at the anchor, fading to the ends',
    Flat: 'The same chroma at every step',
    Constant: 'The same hue as the anchor at every step',
  } as Record<string, string>,
  shift: 'Degrees of hue turn toward the last step',
  contrast: 'Set lightness to meet a contrast level',
  solve: 'Fit those steps to just pass',
  revert: 'Close and drop this edit',
  reset: 'Go back to the palette’s current values',
  applyAll: 'Use these curves for every palette',
  apply: 'Apply to your tokens (one undo)',
} as const;

/** What each scale check looks for. */
export const FLAG_TIP: Record<FlagKind, string> = {
  inversion: 'Lightness breaks the scale’s order',
  'near-duplicate': 'Almost the same color as its neighbor',
  'hue-drift': 'Hue turns over 30° across the scale',
  'uneven-lightness': 'Uneven lightness gaps between steps',
  unordered: 'Step names don’t show an order',
  'missing-steps': 'Other palettes have these steps',
  'outside-gamut': 'Outside the target gamut',
  p3: 'Needs a wide-gamut (P3) screen',
};

export const SEVERITY_TIP: Record<Severity, string> = {
  alert: 'Alert: breaks the DTCG format, or fails contrast for text or with color blindness',
  warning: 'Warning: valid, but likely a mistake',
  info: 'Info: a suggestion',
};

export const CATEGORY_TIP: Record<Category, string> = {
  format: 'Whether the file is DTCG JSON at all',
  structure: 'Token and group names and nesting',
  references: 'Missing, looping or mistyped aliases',
  types: 'Each token’s $type',
  values: 'Each value’s shape, by type',
  metadata: '$description, $extensions, $deprecated',
};
