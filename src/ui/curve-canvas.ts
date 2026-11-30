import { evaluate, type Curve } from '../curves/model';
import { fitToKeys, handlesOf, hasHandles, type Handle, type Point } from '../curves/spline';

/**
 * One curve (lightness, chroma or hue) across a palette's steps, drawn on a
 * canvas with draggable handles.
 *
 * Mouse: drag a handle; double-click empty space to add a handle, or a
 * handle to remove it. Keyboard (canvas focused): ←/→ choose a handle,
 * ↑/↓ change its value (Shift for bigger steps), Delete removes it.
 * The first and last handles stay at their step positions, and so does a
 * pinned one (◆): those move up and down only. Grabbing one of them first
 * fits the curve to them, so the steps between follow.
 *
 * The ends and the pinned step also have Bézier handles: small knobs on a
 * line from the point, which bend the curve between them. The pinned step's
 * two knobs move together, keeping the curve smooth through it; Option (Alt)
 * moves one alone. Grabbing a knob the first time fits the curve to the ends
 * and the pinned step (the points in between are let go), with knobs set to
 * follow the curve as it was; until then they are drawn dashed. Double-click
 * a knob to return its point to its automatic shape. Keyboard: with an end or
 * the pinned step chosen, Alt+↑/↓ turns its handles.
 */

export interface CurveCanvasOptions {
  label: string;
  domain: () => [number, number];
  positions: number[];
  labels: string[];
  /** Positions of the pinned steps, drawn ◆. */
  pinTs: () => number[];
  curve: () => Curve;
  /** Current palette values per step (hollow dots). */
  before: () => number[];
  /** Generated values per step after gamut mapping (filled dots); `mapped` steps get a ring. */
  after: () => { v: number; mapped: boolean }[];
  /** Optional limit lines, e.g. the largest chroma that fits sRGB / P3. */
  guides?: () => { values: (t: number) => number; dash: number[]; label: string }[];
  format: (v: number) => string;
  onChange: (curve: Curve, commit: boolean) => void;
}

const PAD = { l: 44, r: 12, t: 10, b: 22 };
const HIT = 9;

export class CurveCanvas {
  readonly el: HTMLDivElement;
  private canvas: HTMLCanvasElement;
  private readout: HTMLDivElement;
  private drag: { index: number; moved: boolean; side?: 'in' | 'out' } | undefined;
  private selected = -1;

  constructor(private o: CurveCanvasOptions) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'curve-canvas';
    this.canvas.tabIndex = 0;
    this.canvas.setAttribute('role', 'application');
    this.canvas.setAttribute('aria-label', `${o.label} curve. Arrow keys choose a handle and change its value; Delete removes it.`);
    this.readout = document.createElement('div');
    this.readout.className = 'curve-readout';
    this.el = document.createElement('div');
    this.el.className = 'curve-box';
    this.el.append(this.canvas, this.readout);
    this.canvas.addEventListener('pointerdown', (e) => this.down(e));
    this.canvas.addEventListener('pointermove', (e) => this.move(e));
    this.canvas.addEventListener('pointerup', (e) => this.up(e));
    this.canvas.addEventListener('pointercancel', (e) => this.up(e));
    this.canvas.addEventListener('dblclick', (e) => this.double(e));
    this.canvas.addEventListener('keydown', (e) => this.key(e));
    this.canvas.addEventListener('blur', () => {
      this.selected = -1;
      this.draw();
    });
    // Colors come from the theme: redraw when it changes, and let go once the canvas is gone.
    const onTheme = () => (this.canvas.isConnected ? this.draw() : window.removeEventListener('tt-theme', onTheme));
    window.addEventListener('tt-theme', onTheme);
  }

  // -------------------------------------------------------------------------
  // Geometry

  /** The value range shown; held still while a drag is in progress, so the scale doesn't move under the pointer. */
  private frozen: [number, number] | undefined;
  private domain(): [number, number] {
    return this.frozen ?? this.o.domain();
  }

  private size() {
    return { w: this.canvas.clientWidth, h: this.canvas.clientHeight };
  }
  private x(t: number) {
    const { w } = this.size();
    return PAD.l + t * (w - PAD.l - PAD.r);
  }
  private y(v: number) {
    const { h } = this.size();
    const [lo, hi] = this.domain();
    return PAD.t + (1 - (v - lo) / (hi - lo || 1)) * (h - PAD.t - PAD.b);
  }
  private t(x: number) {
    const { w } = this.size();
    return Math.min(1, Math.max(0, (x - PAD.l) / (w - PAD.l - PAD.r)));
  }
  private v(y: number) {
    const { h } = this.size();
    const [lo, hi] = this.domain();
    const v = lo + (1 - (y - PAD.t) / (h - PAD.t - PAD.b)) * (hi - lo);
    return Math.min(hi, Math.max(lo, v));
  }

  private pinned(p: Point) {
    return p.t <= 1e-6 || p.t >= 1 - 1e-6 || this.isAnchor(p);
  }
  private isAnchor(p: Point) {
    return this.o.pinTs().some((t) => Math.abs(p.t - t) < 1e-6);
  }

  /**
   * Whether the curve needs fitting to its key points before its knobs act:
   * it has no handles yet and points between the key points, or it still has
   * a point that was a key point (a step whose pin was let go: it has handles
   * but is no longer pinned).
   */
  private needsFit() {
    const pts = this.o.curve().points;
    const freed = pts.some((p) => !this.pinned(p) && (p.in || p.out));
    return freed || (!hasHandles(pts) && pts.some((p) => !this.pinned(p)));
  }

  /** A step whose pin was let go: its point still has handles, but it is no longer a key point. */
  private freed(p: Point) {
    return !this.pinned(p) && !!(p.in || p.out);
  }

  /**
   * Lets go of steps whose pin was let go, before any edit of the curve: the
   * curve is fitted to its key points, holding those steps where they are, so
   * from this edit on they follow the curve. Returns whether it did.
   */
  private release(commit: boolean): boolean {
    if (!this.o.curve().points.some((p) => this.freed(p))) return false;
    this.update(this.keyed(), commit);
    return true;
  }

  private fitCache: { curve: Curve; pins: string; points: Point[] } | undefined;

  /**
   * The points the knobs belong to: the curve itself, or what grabbing a knob
   * would make of it, fitted to the ends and the pinned step. A step whose pin
   * was let go is held where it is in that fit.
   */
  private keyed(): Point[] {
    const c = this.o.curve();
    if (!this.needsFit()) return [...c.points].sort((a, b) => a.t - b.t);
    const pins = this.o.pinTs().join(',');
    if (this.fitCache?.curve !== c || this.fitCache.pins !== pins) {
      const freed = c.points.filter((p) => !this.pinned(p) && (p.in || p.out)).map((p) => p.t);
      this.fitCache = { curve: c, pins, points: fitToKeys(c.points, c.smooth, this.o.pinTs(), this.o.positions, freed) };
    }
    return this.fitCache.points;
  }

  /** The knobs: each end's one, the pinned step's two, where they act. */
  private knobs(): { index: number; side: 'in' | 'out'; t: number; v: number }[] {
    const pts = this.keyed();
    const smooth = this.o.curve().smooth;
    const out: { index: number; side: 'in' | 'out'; t: number; v: number }[] = [];
    pts.forEach((p, i) => {
      if (!this.pinned(p)) return;
      const hs = handlesOf(pts, smooth, i);
      for (const side of ['in', 'out'] as const) {
        const hd = hs[side];
        if (hd) out.push({ index: i, side, t: p.t + hd.t, v: p.v + hd.v });
      }
    });
    return out;
  }

  private hitKnob(px: number, py: number) {
    let best: { index: number; side: 'in' | 'out' } | undefined;
    let dist = HIT;
    for (const k of this.knobs()) {
      const d = Math.hypot(this.x(k.t) - px, this.y(k.v) - py);
      if (d <= dist) {
        dist = d;
        best = { index: k.index, side: k.side };
      }
    }
    return best;
  }

  /**
   * Sets one handle of a point, the other side turned to match unless `alone`,
   * then keeps what the stretches allow, so the knob sits where it acts.
   */
  private setHandle(pts: Point[], index: number, side: 'in' | 'out', off: Handle, alone: boolean): Point[] {
    const next = pts.map((p) => ({ ...p }));
    const p = next[index]!;
    // A handle points along its own side, never back across its point.
    const t = side === 'out' ? Math.max(off.t, 0.005) : Math.min(off.t, -0.005);
    p[side] = { t, v: off.v };
    const other = side === 'out' ? 'in' : 'out';
    const now = handlesOf(next, this.o.curve().smooth, index);
    if (!alone && now[other]) {
      // The same slope on the other side, at that side's own length.
      const len = Math.abs(now[other]!.t);
      const slope = off.v / t;
      p[other] = { t: other === 'out' ? len : -len, v: slope * (other === 'out' ? len : -len) };
    } else if (now[other]) p[other] = now[other];
    const held = handlesOf(next, this.o.curve().smooth, index);
    if (held.in) p.in = held.in;
    if (held.out) p.out = held.out;
    return next;
  }

  private hit(e: PointerEvent | MouseEvent) {
    const r = this.canvas.getBoundingClientRect();
    const px = e.clientX - r.left;
    const py = e.clientY - r.top;
    const pts = this.o.curve().points;
    let best = -1;
    let dist = HIT;
    pts.forEach((p, i) => {
      // A step let go of its pin is no point to grab: it rides on the curve.
      if (this.freed(p)) return;
      const d = Math.hypot(this.x(p.t) - px, this.y(p.v) - py);
      if (d <= dist) {
        dist = d;
        best = i;
      }
    });
    return { index: best, px, py };
  }

  // -------------------------------------------------------------------------
  // Interaction

  private update(points: Point[], commit: boolean) {
    this.o.onChange({ ...this.o.curve(), points }, commit);
  }

  private down(e: PointerEvent) {
    const r = this.canvas.getBoundingClientRect();
    const knob = this.hitKnob(e.clientX - r.left, e.clientY - r.top);
    if (knob) {
      e.preventDefault();
      this.canvas.focus();
      this.canvas.setPointerCapture(e.pointerId);
      this.frozen = this.o.domain();
      // The first grab fits the curve to its key points: part of this drag, so one undo takes it back.
      const fitted = this.needsFit();
      if (fitted) this.update(this.keyed(), false);
      this.drag = { index: knob.index, moved: fitted, side: knob.side };
      this.selected = knob.index;
      this.draw();
      return;
    }
    let { index } = this.hit(e);
    if (index === -1) return;
    e.preventDefault();
    this.canvas.focus();
    this.canvas.setPointerCapture(e.pointerId);
    this.frozen = this.o.domain();
    // Grabbing an end or the pinned step fits the curve to them first, as grabbing a knob does, so the steps
    // between follow; any first edit also lets go of a step whose pin was let go. The point grabbed is found
    // again by its place.
    const grabbed = this.o.curve().points[index]!;
    const t0 = grabbed.t;
    const released = this.pinned(grabbed) && this.needsFit() ? (this.update(this.keyed(), false), true) : this.release(false);
    if (released) index = this.o.curve().points.findIndex((p) => Math.abs(p.t - t0) < 1e-6);
    if (index === -1) return;
    this.drag = { index, moved: released };
    this.selected = index;
    this.draw();
  }

  private move(e: PointerEvent) {
    const r = this.canvas.getBoundingClientRect();
    if (!this.drag) {
      if (this.hitKnob(e.clientX - r.left, e.clientY - r.top)) {
        this.canvas.style.cursor = 'grab';
        return;
      }
      const { index } = this.hit(e);
      this.canvas.style.cursor = index === -1 ? 'crosshair' : this.pinned(this.o.curve().points[index]!) ? 'ns-resize' : 'grab';
      return;
    }
    if (this.drag.side) {
      const pts = [...this.o.curve().points].sort((a, b) => a.t - b.t);
      const p = pts[this.drag.index]!;
      const [lo, hi] = this.domain();
      // The knob follows the pointer, in the value range shown (not clamped to it: the stretch holds it).
      const { h } = this.size();
      const v = lo + (1 - (e.clientY - r.top - PAD.t) / (h - PAD.t - PAD.b)) * (hi - lo);
      const { w } = this.size();
      const t = (e.clientX - r.left - PAD.l) / (w - PAD.l - PAD.r);
      this.drag.moved = true;
      this.update(this.setHandle(pts, this.drag.index, this.drag.side, { t: t - p.t, v: v - p.v }, e.altKey), false);
      return;
    }
    const pts = this.o.curve().points.map((p) => ({ ...p }));
    const p = pts[this.drag.index]!;
    // The ends and the pinned step move up and down only; the curve passes through them wherever they are.
    p.v = this.v(e.clientY - r.top);
    if (!this.pinned(p)) {
      const lo = (pts[this.drag.index - 1]?.t ?? 0) + 0.01;
      const hi = (pts[this.drag.index + 1]?.t ?? 1) - 0.01;
      p.t = Math.min(hi, Math.max(lo, this.t(e.clientX - r.left)));
    }
    this.drag.moved = true;
    this.update(pts, false);
  }

  private up(e: PointerEvent) {
    if (!this.drag) return;
    if (this.canvas.hasPointerCapture(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId);
    const moved = this.drag.moved;
    this.drag = undefined;
    this.frozen = undefined;
    if (moved) this.update(this.o.curve().points, true);
    else this.draw();
  }

  private double(e: MouseEvent) {
    const r = this.canvas.getBoundingClientRect();
    const knob = this.hitKnob(e.clientX - r.left, e.clientY - r.top);
    if (knob) {
      // Back to its automatic shape: the point keeps its place, its handles go.
      if (this.needsFit()) return;
      const pts = [...this.o.curve().points].sort((a, b) => a.t - b.t).map((p, i) => (i === knob.index ? { t: p.t, v: p.v } : p));
      this.update(pts, true);
      return;
    }
    this.release(true);
    const { index, px } = this.hit(e);
    const pts = this.o.curve().points;
    if (index !== -1) {
      if (this.pinned(pts[index]!)) return;
      this.update(pts.filter((_, i) => i !== index), true);
      return;
    }
    const t = this.t(px);
    const v = evaluate(this.o.curve())(t);
    this.update([...pts, { t, v }].sort((a, b) => a.t - b.t), true);
  }

  private key(e: KeyboardEvent) {
    // An edit by key lets go of a step whose pin was let go, as one by pointer does.
    if (['ArrowUp', 'ArrowDown', 'Delete', 'Backspace'].includes(e.key)) {
      const sel = this.o.curve().points[this.selected];
      const at = sel?.t;
      // Moving an end or the pinned step fits the curve to them first, as a drag does.
      const fit = !!sel && !e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown') && this.pinned(sel) && this.needsFit();
      const done = fit ? (this.update(this.keyed(), true), true) : this.release(true);
      if (done && at !== undefined) this.selected = this.o.curve().points.findIndex((p) => Math.abs(p.t - at) < 1e-6);
    }
    const pts = this.o.curve().points;
    if (!pts.length) return;
    const [lo, hi] = this.domain();
    const step = ((hi - lo) / 100) * (e.shiftKey ? 5 : 1);
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      this.selected = this.selected === -1 ? 0 : Math.min(pts.length - 1, Math.max(0, this.selected + (e.key === 'ArrowRight' ? 1 : -1)));
      this.draw();
    } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && e.altKey && this.selected !== -1 && this.pinned(pts[this.selected]!)) {
      // Turn the handles of an end or the pinned step: fitted first, as a grab would.
      const base = this.keyed();
      const i = base.findIndex((p) => Math.abs(p.t - pts[this.selected]!.t) < 1e-6);
      if (i === -1) return;
      const hs = handlesOf(base, this.o.curve().smooth, i);
      const side = hs.out ? 'out' : 'in';
      const hd = hs[side]!;
      const dv = (e.key === 'ArrowUp' ? step : -step) * (side === 'out' ? 1 : -1);
      this.update(this.setHandle(base, i, side, { t: hd.t, v: hd.v + dv }, false), true);
      this.selected = i;
    } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && this.selected !== -1) {
      const next = pts.map((p, i) => (i === this.selected ? { ...p, v: Math.min(hi, Math.max(lo, p.v + (e.key === 'ArrowUp' ? step : -step))) } : p));
      this.update(next, true);
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && this.selected !== -1 && !this.pinned(pts[this.selected]!)) {
      this.update(pts.filter((_, i) => i !== this.selected), true);
      this.selected = -1;
    } else {
      return;
    }
    e.preventDefault();
  }

  // -------------------------------------------------------------------------
  // Drawing

  draw() {
    const dpr = window.devicePixelRatio || 1;
    const { w, h } = this.size();
    if (!w || !h) return;
    if (this.canvas.width !== Math.round(w * dpr)) this.canvas.width = Math.round(w * dpr);
    if (this.canvas.height !== Math.round(h * dpr)) this.canvas.height = Math.round(h * dpr);
    const ctx = this.canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const css = getComputedStyle(this.canvas);
    const color = (name: string) => css.getPropertyValue(name).trim() || '#888';
    const [lo, hi] = this.domain();
    const plotW = w - PAD.l - PAD.r;

    // Grid and axis labels.
    ctx.font = '10px ui-monospace, Menlo, monospace';
    ctx.fillStyle = color('--muted');
    ctx.strokeStyle = color('--border');
    ctx.lineWidth = 1;
    for (let k = 0; k <= 4; k++) {
      const v = lo + ((hi - lo) * k) / 4;
      const y = Math.round(this.y(v)) + 0.5;
      ctx.beginPath();
      ctx.moveTo(PAD.l, y);
      ctx.lineTo(PAD.l + plotW, y);
      ctx.stroke();
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      ctx.fillText(this.o.format(v), PAD.l - 6, y);
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    this.o.positions.forEach((t, i) => {
      const x = Math.round(this.x(t)) + 0.5;
      ctx.strokeStyle = color('--border');
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.moveTo(x, PAD.t);
      ctx.lineTo(x, h - PAD.b);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = color('--muted');
      ctx.fillText(this.o.labels[i]!, x, h - PAD.b + 5);
    });

    // Limit lines (e.g. gamut chroma).
    for (const g of this.o.guides?.() ?? []) {
      ctx.strokeStyle = color('--warn');
      ctx.setLineDash(g.dash);
      ctx.beginPath();
      for (let k = 0; k <= 80; k++) {
        const t = k / 80;
        const y = this.y(Math.min(hi, g.values(t)));
        if (k === 0) ctx.moveTo(this.x(t), y);
        else ctx.lineTo(this.x(t), y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // The curve.
    const f = evaluate(this.o.curve());
    ctx.strokeStyle = color('--graphic-accent');
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let k = 0; k <= 120; k++) {
      const t = k / 120;
      const y = this.y(Math.min(hi, Math.max(lo, f(t))));
      if (k === 0) ctx.moveTo(this.x(t), y);
      else ctx.lineTo(this.x(t), y);
    }
    ctx.stroke();
    ctx.lineWidth = 1;

    // Before (hollow) and after (filled) values at each step.
    const before = this.o.before();
    const after = this.o.after();
    this.o.positions.forEach((t, i) => {
      const x = this.x(t);
      ctx.strokeStyle = color('--muted');
      ctx.beginPath();
      ctx.arc(x, this.y(before[i]!), 3.5, 0, Math.PI * 2);
      ctx.stroke();
      const a = after[i]!;
      ctx.fillStyle = color('--text');
      ctx.beginPath();
      ctx.arc(x, this.y(Math.min(hi, Math.max(lo, a.v))), 2.5, 0, Math.PI * 2);
      ctx.fill();
      if (a.mapped) {
        ctx.strokeStyle = color('--warn');
        ctx.beginPath();
        ctx.arc(x, this.y(Math.min(hi, a.v)), 6, 0, Math.PI * 2);
        ctx.stroke();
      }
    });

    // Bézier knobs of the ends and the pinned step: dashed until the first grab fits the curve to them.
    const keyed = this.keyed();
    const preview = this.needsFit();
    for (const k of this.knobs()) {
      const p = keyed[k.index]!;
      const x0 = this.x(p.t);
      const y0 = this.y(Math.min(hi, Math.max(lo, p.v)));
      const x1 = this.x(k.t);
      const y1 = this.y(Math.min(hi, Math.max(lo, k.v)));
      ctx.strokeStyle = color('--graphic-accent');
      ctx.lineWidth = 1;
      ctx.setLineDash(preview ? [3, 3] : []);
      ctx.beginPath();
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = color('--surface');
      ctx.beginPath();
      ctx.rect(x1 - 3.5, y1 - 3.5, 7, 7);
      ctx.fill();
      ctx.stroke();
    }

    // Handles; a step let go of its pin is drawn as any step, by its dots.
    this.o.curve().points.forEach((p, i) => {
      if (this.freed(p)) return;
      const x = this.x(p.t);
      const y = this.y(Math.min(hi, Math.max(lo, p.v)));
      ctx.fillStyle = i === this.selected ? color('--graphic-accent') : color('--surface');
      ctx.strokeStyle = color('--graphic-accent');
      ctx.lineWidth = 2;
      ctx.beginPath();
      if (this.isAnchor(p)) {
        ctx.moveTo(x, y - 7);
        ctx.lineTo(x + 7, y);
        ctx.lineTo(x, y + 7);
        ctx.lineTo(x - 7, y);
        ctx.closePath();
      } else {
        ctx.arc(x, y, 5, 0, Math.PI * 2);
      }
      ctx.fill();
      ctx.stroke();
      ctx.lineWidth = 1;
    });

    const sel = this.o.curve().points[this.selected];
    this.readout.textContent = sel ? `${this.o.label}: ${this.o.format(sel.v)}` : '';
  }
}
