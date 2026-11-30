/**
 * Interpolation through curve handles. Each stretch between two points is a
 * cubic Bézier. A point's handles shape the stretches on either side of it:
 *
 * - Without handles of its own, a point's tangent is the monotone cubic
 *   Hermite one (Fritsch–Carlson / PCHIP), so the curve passes through every
 *   point and never overshoots between them: a lightness curve that goes
 *   down at its points goes down everywhere. Its Bézier controls sit a third
 *   of the way along each stretch, which is the same curve exactly.
 * - With handles (`in`, `out`: offsets from the point, set by dragging), the
 *   controls are where the handles say, held inside the stretch: never past
 *   its ends in position, never past its two values. So the curve still
 *   never overshoots, and a stretch that goes down keeps going down.
 */

/** A handle: where its control sits, as an offset from its point. */
export interface Handle {
  t: number;
  v: number;
}

export interface Point {
  t: number;
  v: number;
  /** Toward the previous point (t ≤ 0). */
  in?: Handle;
  /** Toward the next point (t ≥ 0). */
  out?: Handle;
}

/** A stretch between two points as a cubic Bézier: its ends and its two controls. */
export interface Segment {
  p0: Handle;
  c1: Handle;
  c2: Handle;
  p1: Handle;
}

const sorted = (points: readonly Point[]) => [...points].sort((a, b) => a.t - b.t);

/** Each point's automatic tangent: monotone Hermite when smooth, the stretch's slope when not. */
function tangents(p: readonly Point[], smooth: boolean): { m: number[]; h: number[]; d: number[] } {
  const n = p.length;
  const h = p.slice(1).map((q, k) => q.t - p[k]!.t);
  const d = p.slice(1).map((q, k) => (h[k]! === 0 ? 0 : (q.v - p[k]!.v) / h[k]!));
  const m = new Array<number>(n).fill(0);
  if (smooth && n > 1) {
    m[0] = d[0]!;
    m[n - 1] = d[n - 2]!;
    for (let k = 1; k < n - 1; k++) {
      const a = d[k - 1]!;
      const b = d[k]!;
      if (a * b <= 0) m[k] = 0;
      else {
        const w1 = 2 * h[k]! + h[k - 1]!;
        const w2 = h[k]! + 2 * h[k - 1]!;
        m[k] = (w1 + w2) / (w1 / a + w2 / b);
      }
    }
  }
  return { m, h, d };
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/**
 * The stretches of a curve as Béziers, in order. Handles are held inside
 * their stretch: in position between its ends (and the two controls in
 * order), in value between its two values (and in the direction it runs).
 * A stretch with no handle at either end is exactly the Hermite one.
 */
export function segments(points: readonly Point[], smooth: boolean): Segment[] {
  const p = sorted(points);
  const { m, h } = tangents(p, smooth);
  const out: Segment[] = [];
  for (let k = 0; k < p.length - 1; k++) {
    const a = p[k]!;
    const b = p[k + 1]!;
    const hk = h[k]!;
    // Linear stretches have no tangent of their own: the slope of the stretch.
    const ma = smooth ? m[k]! : hk ? (b.v - a.v) / hk : 0;
    const mb = smooth ? m[k + 1]! : ma;
    let o = a.out ?? { t: hk / 3, v: (ma * hk) / 3 };
    let i = b.in ?? { t: -hk / 3, v: (-mb * hk) / 3 };
    if (a.out || b.in) {
      // In position: inside the stretch, the two controls in order.
      let ot = clamp(o.t, 0, hk);
      let it = clamp(-i.t, 0, hk);
      if (ot + it > hk && ot + it > 0) {
        const f = hk / (ot + it);
        ot *= f;
        it *= f;
      }
      // In value: between the stretch's two values, in the direction it runs.
      const lo = Math.min(a.v, b.v);
      const hi = Math.max(a.v, b.v);
      let c1 = clamp(a.v + o.v, lo, hi);
      let c2 = clamp(b.v + i.v, lo, hi);
      if ((b.v - a.v) * (c2 - c1) < 0 || (b.v === a.v && c1 !== c2)) c1 = c2 = (c1 + c2) / 2;
      o = { t: ot, v: c1 - a.v };
      i = { t: -it, v: c2 - b.v };
    }
    out.push({ p0: { t: a.t, v: a.v }, c1: { t: a.t + o.t, v: a.v + o.v }, c2: { t: b.t + i.t, v: b.v + i.v }, p1: { t: b.t, v: b.v } });
  }
  return out;
}

const bez = (a: number, b: number, c: number, d: number, u: number) => {
  const w = 1 - u;
  return w * w * w * a + 3 * w * w * u * b + 3 * w * u * u * c + u * u * u * d;
};

/** The value of one stretch at position t: its Bézier, solved for the parameter that lands on t. */
function along(s: Segment, t: number): number {
  const h = s.p1.t - s.p0.t;
  if (h <= 0) return s.p0.v;
  const x1 = (s.c1.t - s.p0.t) / h;
  const x2 = (s.c2.t - s.p0.t) / h;
  const x = (t - s.p0.t) / h;
  let u = x;
  // Controls a third of the way along: the parameter is the position itself.
  if (Math.abs(x1 - 1 / 3) > 1e-9 || Math.abs(x2 - 2 / 3) > 1e-9) {
    // Position only grows along the stretch (controls held in order), so halving finds it.
    let lo = 0;
    let hi = 1;
    for (let k = 0; k < 40; k++) {
      u = (lo + hi) / 2;
      if (bez(0, x1, x2, 1, u) < x) lo = u;
      else hi = u;
    }
  }
  return bez(s.p0.v, s.c1.v, s.c2.v, s.p1.v, u);
}

export function interpolate(points: readonly Point[], smooth: boolean): (t: number) => number {
  const p = sorted(points);
  if (p.length === 0) return () => 0;
  if (p.length === 1) return () => p[0]!.v;
  const segs = segments(p, smooth);
  const n = p.length;
  return (t: number) => {
    if (t <= p[0]!.t) return p[0]!.v;
    if (t >= p[n - 1]!.t) return p[n - 1]!.v;
    let k = 0;
    while (k < n - 2 && t > p[k + 1]!.t) k++;
    return along(segs[k]!, t);
  };
}

/** The handles a point has in effect, as its stretches hold them: those it was given, or its automatic ones. */
export function handlesOf(points: readonly Point[], smooth: boolean, index: number): { in?: Handle; out?: Handle } {
  const p = sorted(points);
  const segs = segments(p, smooth);
  const at = p[index]!;
  const before = segs[index - 1];
  const after = segs[index];
  return {
    in: before ? { t: before.c2.t - at.t, v: before.c2.v - at.v } : undefined,
    out: after ? { t: after.c1.t - at.t, v: after.c1.v - at.v } : undefined,
  };
}

/** Whether any point of the curve has handles of its own. */
export const hasHandles = (points: readonly Point[]) => points.some((p) => p.in || p.out);

/**
 * A curve through the key points only (the ends and the pinned steps), with
 * handles set so it follows the curve given as closely as it can at each of
 * `samples`, and never overshoots. The points in between are let go: from
 * here the key points' handles shape the stretches between them.
 *
 * Each key point gets one tangent, so the handles on its two sides line up:
 * the curve stays smooth through it. Fitted by least squares on the tangents
 * and a search over each stretch's handle lengths (long handles make the
 * eased S of a lightness scale), pulled a little toward the plain smooth
 * curve where a stretch has few samples to go by, then held so no stretch
 * overshoots. Samples at
 * `hold` (a step just let go of its pin) weigh far more, so the curve keeps
 * them where they were.
 */
export function fitToKeys(points: readonly Point[], smooth: boolean, keys: readonly number[], samples: readonly number[], hold: readonly number[] = []): Point[] {
  const f = interpolate(points, smooth);
  const p = sorted(points);
  if (p.length < 2) return p.map((q) => ({ t: q.t, v: q.v }));
  const lo = p[0]!.t;
  const hi = p[p.length - 1]!.t;
  const ts = [...new Set([lo, hi, ...keys.filter((t) => t > lo && t < hi)].map((t) => Math.round(t * 1e6) / 1e6))].sort((a, b) => a - b);
  const kp = ts.map((t) => ({ t, v: f(t) }));
  const n = kp.length;
  const { m: m0, h, d } = tangents(kp, true);
  const span = Math.max(1e-9, Math.max(...kp.map((q) => q.v)) - Math.min(...kp.map((q) => q.v)));

  // The samples, each with its stretch, its place along it and its weight.
  const pts = samples
    .filter((t) => t > lo && t < hi)
    .map((t) => {
      let k = 0;
      while (k < n - 2 && t > kp[k + 1]!.t) k++;
      return { k, x: h[k] ? (t - kp[k]!.t) / h[k]! : 0, y: f(t), w: hold.some((x) => Math.abs(x - t) < 1e-6) ? 1e3 : 1 };
    });

  // Each stretch's handle lengths, as shares of its width: out of its first point (a) and into its last (b).
  const a = new Array<number>(n - 1).fill(1 / 3);
  const b = new Array<number>(n - 1).fill(1 / 3);

  /** The Bézier weights at place x along a stretch whose controls sit at shares a and 1 − b. */
  const weights = (x: number, ak: number, bk: number) => {
    let u = x;
    if (Math.abs(ak - 1 / 3) > 1e-9 || Math.abs(bk - 1 / 3) > 1e-9) {
      let l = 0;
      let r = 1;
      for (let i = 0; i < 40; i++) {
        u = (l + r) / 2;
        if (bez(0, ak, 1 - bk, 1, u) < x) l = u;
        else r = u;
      }
    }
    const w = 1 - u;
    return [w * w * w, 3 * w * w * u, 3 * w * u * u, u * u * u] as const;
  };

  /** Tangents held so no stretch overshoots: the way each stretch runs, and its two controls in order. */
  const inRange = (m: number[]) => {
    for (let k = 0; k < n; k++) {
      for (const j of [k - 1, k]) {
        const dj = d[j];
        if (dj === undefined) continue;
        const share = j === k ? a[j]! : b[j]!;
        if (dj === 0 || m[k]! * dj < 0) m[k] = 0;
        else m[k] = Math.sign(dj) * Math.min(Math.abs(m[k]!), Math.abs(dj) / share);
      }
    }
    for (let k = 0; k < n - 1; k++) {
      const sum = Math.abs(m[k]!) * a[k]! + Math.abs(m[k + 1]!) * b[k]!;
      const max = Math.abs(d[k]!);
      if (sum > max && sum > 0) {
        m[k] = (m[k]! * max) / sum;
        m[k + 1] = (m[k + 1]! * max) / sum;
      }
    }
    return m;
  };

  /** Least squares on the tangents, for the handle lengths as they are: each sample's value is linear in them. */
  const slopes = () => {
    const A = Array.from({ length: n }, () => new Array<number>(n).fill(0));
    const r = new Array<number>(n).fill(0);
    for (const s of pts) {
      const { k } = s;
      const hk = h[k]!;
      if (!hk) continue;
      const [B0, B1, B2, B3] = weights(s.x, a[k]!, b[k]!);
      const base = (B0 + B1) * kp[k]!.v + (B2 + B3) * kp[k + 1]!.v;
      const row = new Array<number>(n).fill(0);
      row[k] = B1 * a[k]! * hk;
      row[k + 1] = -B2 * b[k]! * hk;
      const y = s.y - base;
      for (let i = 0; i < n; i++) {
        r[i] += s.w * row[i]! * y;
        for (let j = 0; j < n; j++) A[i]![j] += s.w * row[i]! * row[j]!;
      }
    }
    // A light pull toward the plain smooth tangents, so a stretch with no samples still has a shape.
    const ridge = 1e-4 * span * span;
    for (let i = 0; i < n; i++) {
      A[i]![i] += ridge;
      r[i] += ridge * m0[i]!;
    }
    return inRange(solve(A, r) ?? [...m0]);
  };

  /** How far one stretch's samples are from the curve, with these handle lengths and tangents. */
  const miss = (k: number, ak: number, bk: number, m: number[]) => {
    const hk = h[k]!;
    const lo = Math.min(kp[k]!.v, kp[k + 1]!.v);
    const hi = Math.max(kp[k]!.v, kp[k + 1]!.v);
    let c1 = Math.min(hi, Math.max(lo, kp[k]!.v + m[k]! * ak * hk));
    let c2 = Math.min(hi, Math.max(lo, kp[k + 1]!.v - m[k + 1]! * bk * hk));
    if ((kp[k + 1]!.v - kp[k]!.v) * (c2 - c1) < 0) c1 = c2 = (c1 + c2) / 2;
    let e = 0;
    for (const s of pts) {
      if (s.k !== k) continue;
      const [B0, B1, B2, B3] = weights(s.x, ak, bk);
      const v = B0 * kp[k]!.v + B1 * c1 + B2 * c2 + B3 * kp[k + 1]!.v;
      e += s.w * (v - s.y) ** 2;
    }
    return e;
  };

  // Each stretch's handle lengths, searched one stretch at a time, the tangents solved afresh for every
  // pair of lengths tried; a few rounds, as the stretches share the tangents of the points between them.
  const grid = [0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 1 / 3, 0.4, 0.45, 0.5, 0.55, 0.6, 0.7, 0.8, 0.9];
  const total = (m: number[]) => a.reduce((e, _, k) => e + miss(k, a[k]!, b[k]!, m), 0);
  let m = slopes();
  let best = total(m);
  for (let round = 0; round < 3; round++) {
    let better = false;
    for (let k = 0; k < n - 1; k++) {
      const [ka, kb] = [a[k]!, b[k]!];
      let pick: [number, number] = [ka, kb];
      for (const ak of grid)
        for (const bk of grid) {
          if (ak + bk > 0.98) continue;
          a[k] = ak;
          b[k] = bk;
          const mm = slopes();
          const e = total(mm);
          if (e < best - 1e-12) {
            best = e;
            pick = [ak, bk];
            m = mm;
            better = true;
          }
        }
      [a[k], b[k]] = pick;
    }
    if (!better) break;
  }
  m = slopes();
  return kp.map((q, k) => ({
    t: q.t,
    v: q.v,
    ...(k > 0 ? { in: { t: -b[k - 1]! * h[k - 1]!, v: -m[k]! * b[k - 1]! * h[k - 1]! } } : {}),
    ...(k < n - 1 ? { out: { t: a[k]! * h[k]!, v: m[k]! * a[k]! * h[k]! } } : {}),
  }));
}

/** Gaussian elimination with partial pivoting; undefined when the system has no single answer. */
function solve(A: number[][], b: number[]): number[] | undefined {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]!]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r]![c]!) > Math.abs(M[piv]![c]!)) piv = r;
    if (Math.abs(M[piv]![c]!) < 1e-15) return undefined;
    [M[c], M[piv]] = [M[piv]!, M[c]!];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r]![c]! / M[c]![c]!;
      for (let k = c; k <= n; k++) M[r]![k] -= f * M[c]![k]!;
    }
  }
  return M.map((row, i) => row[n]! / row[i]!);
}
