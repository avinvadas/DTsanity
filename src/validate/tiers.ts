import { DTCG_TYPES } from '../legacy/types';
import { makeIssue } from '../model/build';
import { MAY_REFERENCE, pointsAt, tierMismatches, tierNames, tierReadings, tiersOf, tierTokens } from '../model/tiers';
import type { Issue, Model } from '../model/types';

/**
 * Tier rules: base tokens hold values of their own; semantic tokens point at
 * base or semantic tokens; component tokens at semantic or base tokens.
 * Semantic and component tokens with values of their own are noted.
 */
export function tierRules(model: Model): Issue[] {
  const tiers = tiersOf(model);
  const readings = tierReadings(model);
  const mismatches = tierMismatches(model);
  const asked = new Set(mismatches.flatMap((m) => m.tokens));
  const issues: Issue[] = [];
  // Asked once per group, not once per token: the name and what the group does disagree.
  for (const m of mismatches) {
    const first = model.tokens.get(m.tokens[0]!)!;
    issues.push(
      makeIssue(
        'info',
        'references',
        'tier-name-mismatch',
        `The group is named “${m.word}”, but its ${m.tokens.length} tokens hold raw values that other tokens point at, as a palette does. Read as named.`,
        { fileId: first.fileId, target: first.id, keyPath: first.keyPath.slice(0, 1), pos: groupPos(model, first.fileId, first.keyPath[0]!) ?? first.pos },
      ),
    );
  }
  for (const t of model.tokens.values()) {
    if (t.extendedFrom) continue;
    const tier = tiers.get(t.id)!;
    const reading = readings.get(t.id)!;
    const own = tierTokens(model, tier, reading.word);
    const named = tierNames(model)[tier];
    // Only what the files say is a placement; the rest is DTsanity's reading.
    const why = ` ${reading.word ? `Placed at ${reading.word}` : named ? `Treated as ${named}` : `Treated as one of the ${own}`}: ${reading.why}.`;
    const at = { fileId: t.fileId, target: t.id, keyPath: t.keyPath, pos: t.pos };
    if (tier === 'base' && t.refs.length) {
      // A whole-value reference that resolves can be replaced by the value it gives.
      // A type the token has only through its reference is written with the value, or the token would lose it; not a type DTCG doesn't know.
      // A type of its own that disagrees with the reference's is settled first (alias-type-mismatch).
      const own = t.declaredType ?? t.inheritedType;
      const theirs = t.aliasOf ? model.tokens.get(t.aliasOf)?.type : undefined;
      const typed = own === undefined ? t.type !== undefined && (DTCG_TYPES as readonly string[]).includes(t.type) : theirs === undefined || own === theirs;
      // A modifier stays beside the value and still applies, so the value written is the one before it.
      const value = t.modifier ? model.tokens.get(t.aliasOf ?? '')?.value : t.value;
      const fix =
        t.aliasOf && t.resolution === 'ok' && value !== undefined && typed
          ? {
              label: 'Write the value instead',
              preview: { before: String(t.rawValue), after: short(value) },
              edits: [
                { fileId: t.fileId, path: [...t.keyPath, ...t.valuePath], value },
                ...(own === undefined ? [{ fileId: t.fileId, path: [...t.keyPath, '$type'], value: t.type! }] : []),
              ],
            }
          : undefined;
      issues.push(
        makeIssue(
          'warning',
          'references',
          'tier-base-reference',
          `Points at ${t.refs.map((r) => `{${r}}`).join(', ')}; ${own} hold raw values.${why}`,
          at,
          fix,
        ),
      );
      continue;
    }
    for (const ref of new Set(t.refs)) {
      const to = tiers.get(ref);
      if (!to || MAY_REFERENCE[tier].includes(to)) continue;
      issues.push(
        makeIssue(
          'warning',
          'references',
          'tier-reference',
          `Points at {${ref}}, one of the ${tierTokens(model, to, readings.get(ref)?.word)}; ${own} point at ${MAY_REFERENCE[tier].map((x) => tierTokens(model, x)).join(' or ')}.${why}`,
          at,
        ),
      );
    }
    // A reference kept beside the value (Style Dictionary's originalValue) counts: the token does point at its base.
    if (tier !== 'base' && !pointsAt(t, model).length && !asked.has(t.id)) {
      issues.push(
        makeIssue(
          'info',
          'references',
          'tier-hardcoded',
          `Holds a raw value; ${own} point at other tokens.${why}`,
          at,
        ),
      );
    }
  }
  return issues;
}

/** Where a top-level group starts in its file, for findings about the whole group. */
const groupPos = (model: Model, fileId: string, key: string) =>
  [...model.groups.values()].find((g) => g.fileId === fileId && g.keyPath.length === 1 && g.keyPath[0] === key)?.pos;

const short = (v: unknown) => {
  const text = typeof v === 'string' ? v : JSON.stringify(v);
  return text.length > 60 ? `${text.slice(0, 57)}…` : text;
};
