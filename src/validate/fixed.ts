import { cssToDtcg } from '../color/dtcg';
import { colorInfo, distance, type ColorInfo } from '../color/format';
import { makeIssue } from '../model/build';
import { tiersOf, tierTokens } from '../model/tiers';
import type { Issue, Model, Settings } from '../model/types';
import { tokenColor } from '../semantic/pairs';

/**
 * Closer than this in OKLab is the same color written another way (hex, or OKLCH with a few
 * decimals): well under the smallest difference people notice.
 */
const SAME = 0.002;
const SAME_ALPHA = 0.005;
const same = (a: ColorInfo, b: ColorInfo) => distance(a, b) <= SAME && Math.abs(a.oklch.alpha - b.oklch.alpha) <= SAME_ALPHA;

/**
 * The colors the settings list as fixed (a brand color, for one) that no token holding values has
 * anymore. Only presence counts: at any step, under any name, in any theme. Pairs, scales and
 * references that use a fixed color are checked as any other. `models` is every theme's, or the one model.
 */
export function fixedColorIssues(models: readonly Model[], settings: Settings): Issue[] {
  const listed = Object.entries(settings.fixedColors);
  if (!listed.length || !models.some((m) => m.tokens.size)) return [];
  const colors = models.flatMap((m) => {
    const tiers = tiersOf(m);
    return [...m.tokens.values()].flatMap((t) => (tiers.get(t.id) === 'base' ? (tokenColor(t, settings.acceptLegacy) ?? []) : []));
  });
  return listed.flatMap(([name, text]) => {
    const color = colorInfo(cssToDtcg(text));
    if (color && colors.some((c) => same(c, color))) return [];
    const message = color
      ? `Fixed color “${name}” (${text}) isn't among the ${tierTokens(models[0]!, 'base')}, in any theme.`
      : `Fixed color “${name}” is written “${text}” in the settings, which isn't a color DTsanity can read, so it wasn't checked.`;
    return [makeIssue('warning', 'references', 'tier-fixed-color', message)];
  });
}
