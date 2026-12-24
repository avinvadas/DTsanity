import type { Issue, Severity } from '../model/types';
import { RULE_TITLE } from '../model/rules';

/**
 * The severity policy: every check DTsanity runs, with the level it reports
 * at. The defaults below are the built-in policy; the user's changes are kept
 * in Settings.policy (only the rules they changed) and edited on the Policy
 * page. "off" stops the check from reporting at all.
 */

export type Level = Severity | 'off';
export const LEVELS: readonly Level[] = ['alert', 'warning', 'info', 'off'];

/** The user's changes to the defaults, by rule id. */
export type Policy = Readonly<Record<string, Level>>;

export type RuleGroup = 'Format' | 'Structure' | 'Types and values' | 'References' | 'Tiers' | 'Metadata' | 'Contrast' | 'Color blindness' | 'Color scales' | 'Typography';

export interface RuleDef {
  /** Issue code, or the id of a check that isn't an issue (contrast, scale and typography checks). */
  id: string;
  group: RuleGroup;
  title: string;
  /** What the rule looks for, in one sentence. */
  about: string;
  level: Severity;
  /** What DTsanity can do about a finding: see REMEDY. */
  remedy: Remedy;
}

/**
 * What DTsanity does about a rule's findings, stated so users know what is
 * fixed for them and what is left to them:
 * - fix: every finding comes with a one-click fix;
 * - sometimes: a fix when the right change is clear (a close match, an inferable type), otherwise none;
 * - guided: no automatic fix, but a tool here to work on it (re-aliasing, the curve editor, the themes matrix);
 * - none: reported and explained, and listed in the findings report, but the change is yours to make.
 * tests/remedy.test.ts holds the labels to what the checks actually do.
 */
export type Remedy = 'fix' | 'sometimes' | 'guided' | 'none';

export const REMEDY: Record<Remedy, { label: string; about: string; tip: string }> = {
  fix: { label: 'Auto-fix', about: 'Every finding comes with a one-click fix.', tip: 'Every finding has a one-click fix' },
  sometimes: { label: 'Fix when clear', about: 'A one-click fix when the right change is clear; otherwise the change is yours.', tip: 'One-click fix when the change is clear' },
  guided: { label: 'Guided', about: 'No automatic fix, but DTsanity has a tool to work on it.', tip: 'No automatic fix, but a tool to help' },
  none: { label: 'Report only', about: 'DTsanity finds and explains it; the change is yours to make.', tip: 'Reported only; the change is yours' },
};

/** Where to work on a guided rule's findings in DTsanity. */
const GUIDE: Record<string, string> = {
  'file-not-in-theme': 'Add the file to a theme in the themes matrix.',
  'contrast-text': 'Re-alias the pair in its tier view to a token that passes, or reshape the scale in the curve editor.',
  'contrast-ui': 'Re-alias the pair in its tier view to a token that passes, or reshape the scale in the curve editor.',
  'contrast-border': 'Re-alias the pair in its tier view to a token that passes, or reshape the scale in the curve editor.',
  'contrast-inactive': 'Re-alias the pair in its tier view to a token that passes, or reshape the scale in the curve editor.',
  'cvd-pair': 'Re-alias the pair in its tier view, or reshape the scale in the curve editor.',
  'cvd-siblings': 'Re-alias the status tokens in their tier view so they differ in lightness.',
};

const rule = (group: RuleGroup, id: string, level: Severity, remedy: Remedy, about: string, title = RULE_TITLE[id] ?? id): RuleDef => ({ id, group, title, about, level, remedy });

export const RULES: readonly RuleDef[] = [
  rule('Format', 'legacy-format', 'alert', 'fix', 'A file in an older format, such as Tokens Studio or Style Dictionary. Turned off, such files are converted to DTCG and checked.'),
  rule('Format', 'legacy-conversion', 'warning', 'none', 'Something in a legacy file that has no exact DTCG equivalent.'),
  rule('Format', 'json5-syntax', 'warning', 'none', 'A .json file that uses JSON5 syntax (comments, trailing commas…), which most JSON tools can’t read.'),
  rule('Format', 'resolver-missing', 'warning', 'none', 'A file the DTCG resolver names for a theme that isn’t loaded, so that theme is checked without it.'),
  rule('Format', 'value-per-mode', 'warning', 'none', 'A file whose tokens hold one value per mode in the token itself (“$value”: {“light”, “dark”}), which DTCG doesn’t define. DTsanity reads each mode as a theme.'),
  rule('Format', 'unsupported-format', 'warning', 'none', 'A file DTsanity can’t read: neither DTCG nor a Tokens Studio or Style Dictionary file, so most of its tokens (or all) go unread.'),
  rule('Format', 'no-tokens', 'info', 'none', 'A file with no “$value” anywhere.'),
  rule('Format', 'file-not-in-theme', 'info', 'guided', 'A file that no theme reads, so it goes unchecked.'),

  rule('Structure', 'root-not-object', 'alert', 'none', 'The file’s top level is not a JSON object.'),
  rule('Structure', 'duplicate-key', 'warning', 'none', 'The same key twice in one object; only the last one counts.'),
  rule('Structure', 'duplicate-path', 'warning', 'none', 'The same token defined in more than one file or set.'),
  rule('Structure', 'invalid-node', 'alert', 'none', 'An entry that is neither a token nor a group.'),
  rule('Structure', 'unknown-property', 'warning', 'sometimes', 'A “$” property the DTCG format doesn’t define.'),
  rule('Structure', 'token-has-children', 'alert', 'none', 'A token that also contains tokens or groups.'),
  rule('Structure', 'legacy-property', 'alert', 'sometimes', 'An older property such as “value” or “type” without the “$”.'),
  rule('Structure', 'invalid-name', 'alert', 'sometimes', 'A name containing “{”, “}” or “.”, which break references.'),
  rule('Structure', 'empty-group', 'info', 'fix', 'A group with nothing in it.'),
  rule('Structure', 'token-group-conflict', 'alert', 'none', 'A name used for a token in one place and a group in another.'),

  rule('Types and values', 'missing-type', 'alert', 'sometimes', 'A token with no “$type”, on it or on a parent group.'),
  rule('Types and values', 'unknown-type', 'alert', 'sometimes', 'A “$type” the DTCG format doesn’t define.'),
  rule('Types and values', 'alias-type-mismatch', 'warning', 'sometimes', 'A reference to a token of a different type.'),
  rule('Types and values', 'invalid-value', 'alert', 'sometimes', 'A value that doesn’t fit its type.'),
  rule('Types and values', 'legacy-value', 'warning', 'fix', 'A value in an older syntax, such as a color string where DTCG expects an object.'),
  rule('Types and values', 'inconsistent-value', 'warning', 'sometimes', 'A value DTCG accepts but that is likely a mistake or read differently by tools.'),
  rule('Types and values', 'font-fallback', 'info', 'none', 'A font family list that doesn’t end with a generic family such as sans-serif.'),

  rule('References', 'unresolved-reference', 'alert', 'sometimes', 'A reference to a token that doesn’t exist.'),
  rule('References', 'outside-reference', 'info', 'none', 'In pasted text: references to tokens that weren’t pasted. One note for all of them, not a broken reference each.'),
  rule('References', 'reference-to-group', 'alert', 'sometimes', 'A reference to a group instead of a token.'),
  rule('References', 'circular-reference', 'alert', 'none', 'References that lead back to themselves.'),
  rule('References', 'invalid-ref', 'alert', 'none', 'A “$ref” that isn’t a valid JSON pointer.'),
  rule('References', 'unresolved-ref', 'alert', 'none', 'A “$ref” to something that doesn’t exist.'),
  rule('References', 'circular-extends', 'alert', 'none', 'A group that extends itself through “$extends”.'),
  rule('References', 'invalid-extends', 'alert', 'none', 'An “$extends” that isn’t a reference.'),
  rule('References', 'extends-token', 'alert', 'none', 'An “$extends” that points at a token, not a group.'),
  rule('References', 'unresolved-extends', 'alert', 'none', 'An “$extends” to a group that doesn’t exist.'),
  rule('References', 'embedded-reference', 'warning', 'none', 'A reference written inside a longer text value.'),
  rule('References', 'deprecated-reference', 'info', 'none', 'A reference to a token marked “$deprecated”.'),
  rule('References', 'pair-not-found', 'warning', 'none', 'A pair your configuration file lists (“pairs”) that names a token the files don’t have, so it isn’t checked.'),

  rule('Tiers', 'tier-base-reference', 'warning', 'sometimes', 'A token at the tier that holds values points at another token instead.'),
  rule('Tiers', 'tier-reference', 'warning', 'none', 'A token that points at a tier it shouldn’t, such as one that holds values pointing at one that says what they are for.'),
  rule('Tiers', 'tier-hardcoded', 'info', 'none', 'A token above the tier that holds values has a raw value instead of a reference.'),
  rule('Tiers', 'tier-name-mismatch', 'info', 'none', 'A group named as one tier whose tokens all behave as another, such as a group named for a purpose whose raw values the rest points at.'),
  rule('Tiers', 'tier-fixed-color', 'warning', 'none', 'A color your configuration file lists as fixed (“fixedColors”) that no token holding values has anymore. It may sit at any step, under any name.'),
  rule('Tiers', 'tier-color-name', 'warning', 'none', 'A token named for one color (“red”) whose value is clearly another (a blue). Near-grays, and names that only go with a color (“on-red”), are left out.'),

  rule('Metadata', 'invalid-description', 'alert', 'fix', 'A “$description” that isn’t text.'),
  rule('Metadata', 'invalid-type-property', 'alert', 'none', 'A “$type” that isn’t text.'),
  rule('Metadata', 'invalid-deprecated', 'alert', 'none', 'A “$deprecated” that is neither true, false nor text.'),
  rule('Metadata', 'invalid-extensions', 'alert', 'none', 'An “$extensions” that isn’t an object.'),
  rule('Metadata', 'extension-naming', 'warning', 'none', 'An “$extensions” key that isn’t a reverse domain name.'),

  rule('Contrast', 'contrast-text', 'alert', 'guided', 'A text pair below the selected contrast level.', 'Low text contrast'),
  rule('Contrast', 'contrast-ui', 'warning', 'guided', 'An icon or other UI part below the non-text level.', 'Low UI contrast'),
  rule('Contrast', 'contrast-border', 'warning', 'guided', 'A border or outline below the non-text level on the background around it. WCAG 1.4.11 asks for it where the border is what shows the component or its state; a decorative one is exempt.', 'Low border contrast'),
  rule('Contrast', 'contrast-inactive', 'warning', 'guided', 'A disabled or inactive pair, or a subtle, muted or decorative line (a divider, a separator), below its level. WCAG (1.4.3, 1.4.11) doesn’t require contrast of components nobody can use, or of lines that don’t show a component, but people still need to see that they are there.', 'Low contrast, exempt'),

  rule('Color blindness', 'cvd-pair', 'alert', 'guided', 'A pair that passes with typical vision but not with a color-vision deficiency.', 'Fails with color blindness'),
  rule('Color blindness', 'cvd-siblings', 'warning', 'guided', 'Status colors (danger, warning, success…) too close to tell apart.', 'Status colors too close'),

  rule('Color scales', 'scale-inversion', 'warning', 'guided', 'A step lighter or darker than the order of the scale says.', 'Lightness out of order'),
  rule('Color scales', 'scale-near-duplicate', 'warning', 'guided', 'Two neighbouring steps that look almost the same.', 'Near-duplicate steps'),
  rule('Color scales', 'scale-outside-gamut', 'warning', 'guided', 'Steps outside the target gamut.', 'Outside the gamut'),
  rule('Color scales', 'scale-hue-drift', 'info', 'guided', 'A scale whose hue wanders across its steps.', 'Hue drift'),
  rule('Color scales', 'scale-uneven-lightness', 'info', 'guided', 'Lightness gaps between steps that vary a lot.', 'Uneven lightness'),
  rule('Color scales', 'scale-missing-steps', 'info', 'none', 'Steps the other full palettes have and this one doesn’t.', 'Missing steps'),
  rule('Color scales', 'scale-unordered', 'info', 'none', 'Step names that don’t follow a known scale.', 'Unknown step order'),
  rule('Color scales', 'scale-p3', 'info', 'none', 'Display P3 colors outside sRGB, when the target gamut is P3.', 'Uses Display P3'),

  rule('Typography', 'type-same', 'warning', 'none', 'Text styles that resolve to exactly the same values.', 'Styles look the same'),
  rule('Typography', 'type-close', 'warning', 'none', 'Neighbouring sizes less than 10% apart, with the same family and weight.', 'Sizes too close'),
  rule('Typography', 'type-small', 'warning', 'none', 'Text smaller than 12px.', 'Text too small'),
];

const DEFAULTS = new Map(RULES.map((r) => [r.id, r.level]));
const BY_ID = new Map(RULES.map((r) => [r.id, r]));

/** What DTsanity can do about a rule's findings; rules not in the list are report only. */
export const remedyOf = (id: string): Remedy => BY_ID.get(id)?.remedy ?? 'none';

/**
 * The line shown with a finding that has no one-click fix, saying so and
 * where the change can be made instead.
 */
export function noFixNote(id: string): string {
  const remedy = remedyOf(id);
  // Where to work on it; that there is no one-click fix shows already (no fix button, “need your change”).
  if (remedy === 'guided') return GUIDE[id] ?? (id.startsWith('scale-') ? 'Reshape the scale in the curve editor.' : 'Use the tools in its view.');
  if (remedy === 'sometimes') return 'No automatic fix here: the right change isn’t clear. Edit the file, or use the findings report.';
  return 'DTsanity doesn’t fix this one: edit the file, or use the findings report.';
}

/** The level a rule reports at under `policy`. Rules not in the list keep `fallback`. */
export function levelOf(policy: Policy | undefined, id: string, fallback?: Severity): Level {
  return policy?.[id] ?? DEFAULTS.get(id) ?? fallback ?? 'warning';
}

/**
 * Legacy formats have one switch, their check in What to check: with it on, an older-format file is
 * reported and left as it is; with it off, the file is converted to DTCG and checked.
 */
export const acceptsLegacy = (policy: Policy | undefined): boolean => levelOf(policy, 'legacy-format') === 'off';

/** The policy with legacy formats accepted or not; a level set for the check is kept while it stays on. */
export function withLegacy(policy: Policy | undefined, accept: boolean): Record<string, Level> {
  if (accept === acceptsLegacy(policy)) return cleanPolicy(policy);
  return cleanPolicy({ ...policy, 'legacy-format': accept ? 'off' : DEFAULTS.get('legacy-format') });
}

/** The severity a check reports at, or undefined when the policy turns it off. */
export function severityOf(policy: Policy | undefined, id: string, fallback?: Severity): Severity | undefined {
  const l = levelOf(policy, id, fallback);
  return l === 'off' ? undefined : l;
}

/**
 * Give findings the severity the policy sets for their rule, dropping the
 * ones it turns off. `idOf` maps a finding to its rule id; a finding of a
 * rule the policy doesn't list keeps its own severity.
 */
export function withPolicy<T extends { severity: Severity }>(items: readonly T[], policy: Policy | undefined, idOf: (x: T) => string): T[] {
  if (!policy || !Object.keys(policy).length) return [...items];
  return items.flatMap((x) => {
    const id = idOf(x);
    const sev = DEFAULTS.has(id) || policy[id] ? severityOf(policy, id, x.severity) : x.severity;
    if (!sev) return [];
    return sev === x.severity ? [x] : [{ ...x, severity: sev }];
  });
}

export const issuesWithPolicy = (issues: readonly Issue[], policy: Policy | undefined) => withPolicy(issues, policy, (i) => i.code);

/**
 * Keep only valid changes that differ from the defaults: what Settings.policy stores. "error", the
 * name earlier versions gave "alert", is read as "alert", so older configuration files still apply.
 */
export function cleanPolicy(raw: unknown): Record<string, Level> {
  const out: Record<string, Level> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [id, given] of Object.entries(raw as Record<string, unknown>)) {
    const level = given === 'error' ? 'alert' : given;
    if (DEFAULTS.has(id) && LEVELS.includes(level as Level) && level !== DEFAULTS.get(id)) out[id] = level as Level;
  }
  return out;
}

/** The severest of `tones`, if any. */
export function severest(tones: Iterable<Severity | undefined>): Severity | undefined {
  const all = new Set(tones);
  return all.has('alert') ? 'alert' : all.has('warning') ? 'warning' : all.has('info') ? 'info' : undefined;
}
