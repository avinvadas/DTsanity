import { VISIONS, type Vision } from '../color/cvd';
import { applyPairEdits, checkPair, parentBackgrounds, colorTokenIds, listedPairs, describedBackgrounds, detectPairs, glyphOf, isInactive, levelOf, pageBackground, type Pair, type PairCheck } from '../semantic/pairs';
import { checkSiblings, detectSiblings, type SiblingCheck, type SiblingGroup } from '../semantic/siblings';
import { componentOf, tiersOf, type Tier } from '../model/tiers';
import { severityOf } from '../policy/rules';
import type { Severity } from '../model/types';
import { allModels, type AppState } from './app';

export interface PairRow {
  pair: Pair;
  /** Per vision type, one check per theme (or one without themes); undefined where a token is missing. */
  seen: Record<Vision, (PairCheck | undefined)[]>;
  /** False when the pair fails in any theme it exists in, with typical vision. True when the policy turns its contrast check off. */
  pass: boolean;
  /** The severity a contrast failure of this pair reports at (by the policy, for its kind). */
  tone: Severity;
  /** The severity of its color-vision failures. */
  cvdTone: Severity;
  /** Deficiencies under which the pair fails in some theme though it passes with typical vision. */
  cvdFails: Vision[];
  /** Component when either token is a component token in some theme; semantic otherwise. */
  tier: 'semantic' | 'component';
  /** Which of the two tokens are component tokens. */
  components: { fg: boolean; bg: boolean };
  /** Each token's tier, from the first theme that has it. */
  tiers: { fg: Tier; bg: Tier };
  /** For a component pair, the component it belongs to (`button`). */
  component?: string;
}

export interface SiblingRow {
  group: SiblingGroup;
  /** For a component group, the component it belongs to. */
  component?: string;
  /** Component when its members are component tokens; semantic otherwise. */
  tier: 'semantic' | 'component';
  /** One check per theme; undefined where fewer than two members exist. */
  checks: (SiblingCheck | undefined)[];
  /** The severity of the group's failures; undefined when the policy turns the check off. */
  tone?: Severity;
}

export interface PairsResult {
  /** Color tokens across every theme, for adding pairs by hand. */
  colorIds: string[];
  rows: PairRow[];
  siblings: SiblingRow[];
  /** True when the user changed the detected pairs. */
  edited: boolean;
}

/**
 * The rule a pair's contrast is held to: text, other UI parts, a border
 * (required only where it is what shows the component, which the files can't
 * tell), or an inactive state (which WCAG doesn't ask for contrast).
 */
export function contrastRule(pair: Pair): 'contrast-text' | 'contrast-ui' | 'contrast-border' | 'contrast-inactive' {
  if (isInactive(pair)) return 'contrast-inactive';
  if (pair.kind === 'text') return 'contrast-text';
  return glyphOf(pair) === 'border' ? 'contrast-border' : 'contrast-ui';
}

let cache: { key: unknown[]; result: PairsResult } | undefined;

const passes = (checks: (PairCheck | undefined)[]) => checks.every((c) => !c || c.pass);

/** Pairs and sibling groups for the current state, checked in every theme and vision type; recomputed only when their inputs change. */
export function pairsOf(s: AppState): PairsResult {
  const key = [s.model, s.themeModels, s.pairEdits, s.settings.contrast, s.settings.contrastLevel, s.settings.cvdDistance, s.settings.policy, s.settings.pairs];
  const policy = s.settings.policy;
  const cvdLevel = severityOf(policy, 'cvd-pair');
  const siblingLevel = severityOf(policy, 'cvd-siblings');
  if (cache && cache.key.every((k, i) => k === key[i])) return cache.result;
  const models = allModels(s);
  const colorIds = colorTokenIds(models);
  const descriptions = new Map<string, string>();
  for (const m of models) for (const t of m.tokens.values()) if (t.description && !descriptions.has(t.id)) descriptions.set(t.id, t.description);
  const tiers = models.map(tiersOf);
  // A palette (base) color that other tokens point at is a raw value for them, not used on a surface itself:
  // the tokens that reference it are the ones paired. A base-tier token nothing points at may be used directly, so it stays.
  const isBase = (id: string) => tiers.every((t) => (t.get(id) ?? 'base') === 'base');
  const referenced = new Set(models.flatMap((m) => [...m.tokens.values()].flatMap((t) => (t.aliasOf && !isBase(t.id) ? [t.aliasOf] : []))));
  const placedIds = colorIds.filter((id) => !(isBase(id) && referenced.has(id)));
  // Pairs listed in the settings are checked as they are, whatever the names say, and stand where a guess would:
  // a listed foreground whose name matches no background isn't also tried on the page.
  const listed = listedPairs(s.settings.pairs, new Set(colorIds));
  const detected = detectPairs(placedIds, describedBackgrounds(models), descriptions, { listed: new Set(listed.map((p) => p.fg)) });
  const own = new Set(listed.map((p) => p.id));
  const pairs = applyPairEdits([...detected.filter((p) => !own.has(p.id)), ...listed], s.pairEdits);
  const isComponent = (id: string) => tiers.some((t) => t.get(id) === 'component');
  const tierOfId = (id: string): Tier => tiers.map((t) => t.get(id)).find(Boolean) ?? 'semantic';
  const componentName = (id: string) => {
    const t = models.map((m) => m.tokens.get(id)).find(Boolean);
    return t ? componentOf(t) : id;
  };
  // Translucent backgrounds are blended over what they sit on: a nested component's over its parent's background, others over the page.
  const placed = new Map<string, { path: readonly string[]; at: number }>();
  for (const id of colorIds) {
    const t = models.map((m) => m.tokens.get(id)).find(Boolean);
    if (t && isComponent(id)) placed.set(id, { path: t.path, at: t.path.indexOf(componentOf(t)) });
  }
  const beneath = { page: pageBackground(colorIds), parents: parentBackgrounds(placed) };
  const rows = pairs.map((pair) => {
    // Each theme at its own level: enhanced for a high-contrast theme.
    const seen = Object.fromEntries(VISIONS.map(({ id }) => [id, models.map((m, i) => checkPair(pair, m, s.settings.contrast, id, levelOf(s.settings.contrastLevel, s.themeModels[i]?.theme.contrast), beneath))])) as PairRow['seen'];
    const level = severityOf(policy, contrastRule(pair));
    const measured = passes(seen.normal);
    // A check the policy turns off doesn't fail.
    const pass = measured || !level;
    const components = { fg: isComponent(pair.fg), bg: isComponent(pair.bg) };
    const tier: PairRow['tier'] = components.fg || components.bg ? 'component' : 'semantic';
    const component = tier === 'component' ? componentName(components.fg ? pair.fg : pair.bg) : undefined;
    return { pair, seen, pass, tier, components, tiers: { fg: tierOfId(pair.fg), bg: tierOfId(pair.bg) }, ...(component ? { component } : {}), tone: level ?? 'info', cvdTone: cvdLevel ?? 'info', cvdFails: measured && cvdLevel ? VISIONS.filter(({ id }) => !passes(seen[id])).map((v) => v.id) : [] };
  });
  const siblings = detectSiblings(placedIds).map((group) => ({
    group,
    tier: group.members.some(isComponent) ? ('component' as const) : ('semantic' as const),
    ...(group.members.some(isComponent) ? { component: componentName(group.members.find(isComponent)!) } : {}),
    checks: models.map((m) => checkSiblings(group, m, s.settings.cvdDistance)),
    ...(siblingLevel ? { tone: siblingLevel } : {}),
  }));
  const e = s.pairEdits;
  const result = { colorIds, rows, siblings, edited: e.added.length + e.removed.length + Object.keys(e.kinds).length > 0 };
  cache = { key, result };
  return result;
}

/** Whether a sibling group can't be told apart in some theme: with any vision type but achromatopsia (rare, so only informational). */
export const siblingFails = (r: SiblingRow) => r.tone !== undefined && r.checks.some((c) => c?.results.some((x) => !x.pass && x.vision !== 'achroma'));
