import { describe, expect, it } from 'vitest';
import { colorInfo, likeness, stands } from '../src/color/format';
import { DEFAULT_SETTINGS } from '../src/model/defaults';
import { aliasCandidates, closestBase } from '../src/semantic/pairs';
import { closestParts, partCandidates } from '../src/semantic/typography';
import { analyze } from '../src/validate';
import { loadText } from './helpers';

const hex = (h: string) => ({ colorSpace: 'srgb', components: [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) });
const set = {
  base: {
    gray: { $type: 'color', 100: { $value: hex('#eeeeee') }, 400: { $value: hex('#999999') }, 500: { $value: hex('#777777') }, 600: { $value: hex('#6b6b6b') }, 900: { $value: hex('#111111') } },
    size: { $type: 'dimension', s: { $value: { value: 12, unit: 'px' } }, m: { $value: { value: 1, unit: 'rem' } }, l: { $value: { value: 20, unit: 'px' } }, em: { $value: { value: 1, unit: 'em' } } },
  },
  semantic: {
    text: { $type: 'color', muted: { $value: hex('#757575') }, other: { $value: '{base.gray.500}' } },
    type: { $type: 'typography', body: { $value: { fontFamily: 'Arial', fontSize: { value: 17, unit: 'px' }, fontWeight: 400, letterSpacing: { value: 0, unit: 'px' }, lineHeight: 1.5 } } },
  },
};
const model = analyze([loadText(JSON.stringify(set))], DEFAULT_SETTINGS);

describe('the base tokens closest to a raw value', () => {
  const all = aliasCandidates(model, 'semantic.text.muted').flatMap((g) => g.tokens);
  const to = colorInfo(hex('#757575'))!;
  const ids = (fits: Parameters<typeof closestBase>[3]) => closestBase(model, all, to, fits).map((c) => c.id);

  it('are the two nearest colors, the one that passes first', () => {
    expect(ids(() => ({ pass: true, value: 5 }))).toEqual(['base.gray.500', 'base.gray.600']);
    expect(ids((c) => ({ pass: c.id.endsWith('600'), value: 5 }))).toEqual(['base.gray.600', 'base.gray.500']);
  });

  it('keep the hue and the lightness: no gray for a pale blue, no purple for a blue', () => {
    const at = (l: number, c: number, h: number) => colorInfo({ colorSpace: 'oklch', components: [l, c, h] })!;
    const paleBlue = at(0.9, 0.035, 250);
    expect(likeness(paleBlue, at(0.95, 0.03, 250))).toBeLessThan(likeness(paleBlue, at(0.9, 0, 0)));
    const blue = at(0.55, 0.15, 255);
    expect(likeness(blue, at(0.62, 0.16, 255))).toBeLessThan(likeness(blue, at(0.55, 0.15, 295)));
    expect(likeness(blue, at(0.6, 0.15, 255))).toBeLessThan(likeness(blue, at(0.75, 0.15, 255)));
    // Red on both sides of 0°.
    expect(likeness(at(0.6, 0.2, 358), at(0.6, 0.2, 4))).toBeLessThan(0.05);
  });

  it('are left out when none is near: 15° of hue, 7 of lightness, and no strong red for a brown', () => {
    const at = (l: number, c: number, h: number) => colorInfo({ colorSpace: 'oklch', components: [l, c, h] })!;
    const c = at(0.5, 0.1, 5);
    expect(stands(c, at(0.56, 0.1, 351))).toBe(true);
    expect(stands(c, at(0.5, 0.1, 21))).toBe(false);
    expect(stands(c, at(0.58, 0.1, 5))).toBe(false);
    expect(stands(at(0.5, 0, 0), at(0.52, 0.01, 200))).toBe(true);
    expect(stands(at(0.5, 0, 0), at(0.5, 0.1, 5))).toBe(false);
    expect(stands(colorInfo(hex('#24211f'))!, colorInfo(hex('#3e2300'))!)).toBe(false);
    for (const brown of ['#8b4513', '#7a3b2e', '#6f4e37', '#a0522d', '#92400e'])
      for (const red of ['#dc2626', '#b91c1c', '#991b1b']) expect([brown, red, stands(colorInfo(hex(brown))!, colorInfo(hex(red))!)]).toEqual([brown, red, false]);
    expect(closestBase(model, all, colorInfo(hex('#8b4513'))!, () => undefined)).toEqual([]);
  });

  it('are ordered by contrast when neither passes', () => {
    expect(ids((c) => ({ pass: false, value: c.id.endsWith('600') ? 4 : 3 }))).toEqual(['base.gray.600', 'base.gray.500']);
  });

  it('are left out for numbers too when none is near', () => {
    const of = (key: 'fontSize' | 'fontWeight' | 'lineHeight' | 'letterSpacing', literal: unknown, values: unknown[]) => {
      const type = { fontSize: 'dimension', fontWeight: 'fontWeight', lineHeight: 'number', letterSpacing: 'dimension' }[key];
      const m = analyze([loadText(JSON.stringify({ base: { x: { $type: type, ...Object.fromEntries(values.map((v, i) => [`n${i}`, { $value: v }])) } } }))], DEFAULT_SETTINGS);
      return closestParts(m, key, literal, values.map((value, i) => ({ id: `base.x.n${i}`, value, same: false }))).map((c) => c.value);
    };
    const px = (value: number) => ({ value, unit: 'px' });
    expect(of('fontSize', px(24), [px(20), px(28)])).toEqual([]);
    expect(of('fontSize', px(15), [px(14), px(16), px(20)])).toEqual([px(16), px(14)].sort((a, b) => a.value - b.value));
    expect(of('fontWeight', 650, [400, 600, 700])).toEqual([600, 700]);
    expect(of('fontWeight', 800, [400, 700])).toEqual([]);
    expect(of('lineHeight', 1.45, [1.1, 1.4, 1.5])).toEqual([1.4, 1.5]);
    expect(of('lineHeight', 2, [1.5, 1.75])).toEqual([]);
    // Letter spacing 0 is not close to a font size of 14px.
    expect(of('letterSpacing', px(0), [px(14), px(16)])).toEqual([]);
    expect(of('letterSpacing', px(0.3), [px(0), px(0.2), px(0.5), px(1)])).toEqual([px(0.2), px(0.5)]);
  });

  it('are the nearest sizes for a part of a style, only in units that compare', () => {
    const tokens = partCandidates(model, 'semantic.type.body', 'fontSize').flatMap((g) => g.tokens);
    expect(closestParts(model, 'fontSize', { value: 17, unit: 'px' }, tokens).map((c) => c.id)).toEqual(['base.size.m']);
  });
});
