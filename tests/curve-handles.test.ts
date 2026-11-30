import { describe, expect, it } from 'vitest';
import { generate, initialState, setAnchorColor, togglePin, type CurveState } from '../src/curves/model';
import { fitToKeys, handlesOf, interpolate, type Point } from '../src/curves/spline';
import { DEFAULT_SETTINGS } from '../src/model/defaults';
import { detectPalettes } from '../src/palette/detect';
import { analyze } from '../src/validate';
import { loadFixture } from './helpers';

/** The monotone Hermite curve as it was before handles: the reference for curves that have none. */
function hermite(points: Point[], t: number): number {
  const p = [...points].sort((a, b) => a.t - b.t);
  const n = p.length;
  const h = p.slice(1).map((q, k) => q.t - p[k]!.t);
  const d = p.slice(1).map((q, k) => (q.v - p[k]!.v) / h[k]!);
  const m = new Array<number>(n).fill(0);
  m[0] = d[0]!;
  m[n - 1] = d[n - 2]!;
  for (let k = 1; k < n - 1; k++) {
    const a = d[k - 1]!;
    const b = d[k]!;
    if (a * b <= 0) continue;
    const w1 = 2 * h[k]! + h[k - 1]!;
    const w2 = h[k]! + 2 * h[k - 1]!;
    m[k] = (w1 + w2) / (w1 / a + w2 / b);
  }
  if (t <= p[0]!.t) return p[0]!.v;
  if (t >= p[n - 1]!.t) return p[n - 1]!.v;
  let k = 0;
  while (k < n - 2 && t > p[k + 1]!.t) k++;
  const s = (t - p[k]!.t) / h[k]!;
  const s2 = s * s;
  const s3 = s2 * s;
  return (2 * s3 - 3 * s2 + 1) * p[k]!.v + (s3 - 2 * s2 + s) * h[k]! * m[k]! + (-2 * s3 + 3 * s2) * p[k + 1]!.v + (s3 - s2) * h[k]! * m[k + 1]!;
}

const steps = [0.97, 0.93, 0.86, 0.76, 0.66, 0.57, 0.48, 0.39, 0.3, 0.22, 0.15];
const curve: Point[] = steps.map((v, i) => ({ t: i / (steps.length - 1), v }));
const samples = curve.map((p) => p.t);

const monotoneDown = (f: (t: number) => number) => {
  let prev = Infinity;
  for (let t = 0; t <= 1.0000001; t += 0.005) {
    if (f(t) > prev + 1e-9) return false;
    prev = f(t);
  }
  return true;
};

describe('curve handles', () => {
  it('leaves a curve without handles exactly as before', () => {
    const f = interpolate(curve, true);
    for (let t = 0; t <= 1; t += 0.013) expect(f(t)).toBeCloseTo(hermite(curve, t), 12);
  });

  it('fits a curve to its ends and pinned step: through them, close to the steps, never overshooting', () => {
    const fitted = fitToKeys(curve, true, [0.5], samples);
    expect(fitted.map((p) => p.t)).toEqual([0, 0.5, 1]);
    const f = interpolate(fitted, true);
    expect(f(0)).toBeCloseTo(steps[0]!, 10);
    expect(f(0.5)).toBeCloseTo(steps[5]!, 10);
    expect(f(1)).toBeCloseTo(steps[10]!, 10);
    for (const [i, v] of steps.entries()) expect(Math.abs(f(i / 10) - v)).toBeLessThan(0.02);
    expect(monotoneDown(f)).toBe(true);
    // One tangent through the pinned step: its two handles line up.
    const hs = handlesOf(fitted, true, 1);
    expect(hs.in!.v / hs.in!.t).toBeCloseTo(hs.out!.v / hs.out!.t, 10);
  });

  it('holds a handle dragged past its stretch, so the curve still never overshoots', () => {
    const fitted = fitToKeys(curve, true, [0.5], samples);
    // The start's handle pulled far up and past the pinned step; the end's pulled far below.
    fitted[0] = { ...fitted[0]!, out: { t: 0.9, v: 2 } };
    fitted[2] = { ...fitted[2]!, in: { t: -0.9, v: -2 } };
    const f = interpolate(fitted, true);
    expect(monotoneDown(f)).toBe(true);
    for (let t = 0; t <= 1; t += 0.01) {
      expect(f(t)).toBeLessThanOrEqual(steps[0]! + 1e-9);
      expect(f(t)).toBeGreaterThanOrEqual(steps[10]! - 1e-9);
    }
    // Where a handle acts is inside its stretch.
    const start = handlesOf(fitted, true, 0).out!;
    expect(start.t).toBeLessThanOrEqual(0.5 + 1e-9);
    expect(start.v).toBeLessThanOrEqual(1e-9);
  });

  it('bends the stretch between its points: a steeper start handle darkens the early steps', () => {
    const fitted = fitToKeys(curve, true, [0.5], samples);
    const before = interpolate(fitted, true)(0.2);
    const steeper = fitted.map((p, i) => (i === 0 ? { ...p, out: { t: p.out!.t, v: p.out!.v * 2 } } : p));
    expect(interpolate(steeper, true)(0.2)).toBeLessThan(before);
    // The other stretch is untouched.
    expect(interpolate(steeper, true)(0.8)).toBeCloseTo(interpolate(fitted, true)(0.8), 10);
  });

  it('keeps a pinned step’s handles when its color changes', () => {
    const palettes = detectPalettes(analyze([loadFixture('palettes.tokens.json')], DEFAULT_SETTINGS), {}, 'srgb');
    const blue = palettes.palettes.find((p) => p.id === 'color.blue')!;
    let s = togglePin(blue, initialState(blue, null), 5);
    s = togglePin(blue, s, 5);
    const t = s.curves.l.points.find((p) => Math.abs(p.t - 0.5) < 1e-6)?.t ?? s.curves.l.points[1]!.t;
    const withHandles = { ...s, curves: { ...s.curves, l: { ...s.curves.l, points: s.curves.l.points.map((p) => (p.t === t ? { ...p, in: { t: -0.1, v: 0.05 }, out: { t: 0.1, v: -0.05 } } : p)) } } };
    const next = setAnchorColor(blue, { ...withHandles, pinned: false }, { l: 0.5 });
    const p = next.curves.l.points.find((q) => Math.abs(q.t - next.curves.l.points.find((r) => r.in || r.out)!.t) < 1e-6)!;
    expect(p.in).toEqual({ t: -0.1, v: 0.05 });
    expect(p.out).toEqual({ t: 0.1, v: -0.05 });
  });

  describe('when the pin changes', () => {
    const palettes = detectPalettes(analyze([loadFixture('palettes.tokens.json')], DEFAULT_SETTINGS), {}, 'srgb');
    const blue = palettes.palettes.find((p) => p.id === 'color.blue')!;
    const t5 = blue.swatches.length > 1 ? 5 / (blue.swatches.length - 1) : 0;
    /** Pinned on step 5, with the curves fitted to their ends and the pin, as the first grab of a knob does. */
    const shaped = (): CurveState => {
      const s = togglePin(blue, initialState(blue, null), 5);
      const fit = (c: CurveState['curves']['l']) => ({ ...c, points: fitToKeys(c.points, c.smooth, [t5], blue.swatches.map((_, i) => i / (blue.swatches.length - 1))) });
      return { ...s, curves: { l: fit(s.curves.l), c: fit(s.curves.c), h: fit(s.curves.h) } };
    };

    it('a step let go keeps its color, then follows the end handles once the curve is fitted again', () => {
      const s = shaped();
      const before = generate(blue, s, 'srgb').map((g) => g.info.oklch.l);
      const freed = togglePin(blue, s, 5);
      expect(freed.pinned).toBe(false);
      // Letting go changes nothing.
      expect(generate(blue, freed, 'srgb').map((g) => g.info.oklch.l)).toEqual(before);
      // The next grab fits the curve to the ends alone, holding the step let go where it was.
      const pos = blue.swatches.map((_, i) => i / (blue.swatches.length - 1));
      const ends = fitToKeys(freed.curves.l.points, true, [], pos, [t5]);
      expect(ends.map((p) => p.t)).toEqual([0, 1]);
      expect(Math.abs(interpolate(ends, true)(t5) - before[5]!)).toBeLessThan(0.002);
      // From then on the end's handle reaches it: a steeper start darkens it.
      const steeper = ends.map((p, i) => (i === 0 ? { ...p, out: { t: p.out!.t, v: p.out!.v * 2 - 0.05 } } : p));
      expect(interpolate(steeper, true)(t5)).toBeLessThan(interpolate(ends, true)(t5) - 0.002);
    });

    it('pinning another step keeps the curve’s shape, and the new pin gets handles', () => {
      const s = shaped();
      const moved = togglePin(blue, s, 3);
      const t3 = 3 / (blue.swatches.length - 1);
      expect(moved.curves.l.points.map((p) => Math.round(p.t * 1e6) / 1e6)).toEqual([0, Math.round(t3 * 1e6) / 1e6, 1]);
      const pin = moved.curves.l.points[1]!;
      expect(pin.in && pin.out).toBeTruthy();
      const was = generate(blue, s, 'srgb').map((g) => g.info.oklch.l);
      const now = generate(blue, moved, 'srgb').map((g) => g.info.oklch.l);
      // The step let go stays where it was; the others move at most a little, as a curve through fewer points allows.
      expect(Math.abs(now[5]! - was[5]!)).toBeLessThan(0.01);
      for (const [i, l] of now.entries()) expect(Math.abs(l - was[i]!)).toBeLessThan(0.02);
    });

    it('leaves a curve without handles as it was', () => {
      const s = togglePin(blue, initialState(blue, null), 5);
      const freed = togglePin(blue, s, 5);
      expect(freed.curves.l.points.length).toBe(s.curves.l.points.length);
    });
  });
});
