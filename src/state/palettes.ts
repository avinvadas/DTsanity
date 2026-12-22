import { detectPalettes, type PaletteSet } from '../palette/detect';
import { withPolicy } from '../policy/rules';
import type { AppState } from './app';
import { keep } from './keep';

const kept = keep<PaletteSet>();

/** Palettes for the current state, recomputed only when the model, overrides, gamut or policy change. Scale flags take the policy's levels. */
export function palettesOf(s: AppState): PaletteSet {
  const { gamut, policy } = s.settings;
  return kept([s.model, s.paletteOverrides, gamut, policy], () => {
    const found = detectPalettes(s.model, s.paletteOverrides, gamut);
    return { ...found, palettes: found.palettes.map((p) => ({ ...p, flags: withPolicy(p.flags, policy, (f) => `scale-${f.kind}`) })) };
  });
}
