import { beforeEach, describe, expect, it } from 'vitest';
import { fixPrompt } from '../src/io/prompt';
import { isLoadError, parseSource } from '../src/io/load';
import { DEFAULT_SETTINGS } from '../src/model/defaults';
import { pageSurfacesFor } from '../src/semantic/pairs';
import { addFiles, clearAll, store, updateSettings } from '../src/state/app';
import { pairsOf } from '../src/state/pairs';

/** A see-through background is taken to sit on the set's opaque surface, unless something says otherwise. */

const color = (hex: string, alpha = 1) => ({
  $value: { colorSpace: 'srgb', components: [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255), ...(alpha < 1 ? { alpha } : {}), hex },
});
const load = (tokens: Record<string, unknown>) => {
  const r = parseSource({ name: 'tokens.json', text: JSON.stringify({ $type: 'color', ...tokens }), origin: 'file' }, DEFAULT_SETTINGS);
  if (isLoadError(r)) throw new Error(r.message);
  clearAll();
  updateSettings(DEFAULT_SETTINGS);
  addFiles([r]);
  return store.get();
};
const badge = { badge: { info: { background: color('#0050b0', 0.1), text: color('#0050b0') } } };
const check = (tokens: Record<string, unknown>) => pairsOf(load(tokens)).rows.find((r) => r.pair.fg === 'badge.info.text')?.seen.normal[0];

beforeEach(() => clearAll());

describe('a see-through background', () => {
  it.each([
    ['background.1', { background: { 1: color('#ffffff') } }],
    ['bg.body', { bg: { body: color('#ffffff'), danger: color('#c00000') } }],
    ['elevation.surface', { elevation: { surface: color('#ffffff') } }],
  ])('sits on %s, which the set has for a page', (id, surfaces) => {
    const c = check({ ...surfaces, ...badge });
    expect(c?.under?.surface).toBe(id);
    expect(c?.pass).toBe(true);
  });

  it('sits on the page background where there is one, as before', () => {
    const c = check({ background: { default: color('#ffffff'), 1: color('#000000') }, ...badge });
    expect(c?.under?.page.oklch.l).toBeCloseTo(1, 2);
    expect(c?.under?.surface).toBeUndefined();
  });

  it('sits on an opaque surface where the page background is see-through itself', () => {
    expect(check({ background: { $root: color('#000000', 0.4) }, bg: { body: color('#ffffff') }, ...badge })?.under?.surface).toBe('bg.body');
  });

  it('is not measured where no surface is known: it is never taken as solid', () => {
    expect(check({ bg: { danger: color('#c00000') }, ...badge })).toBeUndefined();
  });

  describe('with several surfaces, for elevation and emphasis', () => {
    const chip = { chip: { background: color('#7f9fd0', 0.35), text: color('#c8c8c8') } };
    const seen = (tokens: Record<string, unknown>) => pairsOf(load({ ...tokens, ...chip })).rows.find((r) => r.pair.fg === 'chip.text')?.seen.normal[0];
    const page = { background: { default: color('#18171d') } };

    it('is reported on the one where it holds least', () => {
      const alone = seen(page);
      const both = seen({ background: { ...page.background, raised: color('#3a383d') } });
      expect(alone?.under?.surface).toBeUndefined();
      expect(both?.under?.surface).toBe('background.raised');
      expect(both!.results[0]!.value).toBeLessThan(alone!.results[0]!.value);
    });

    it('is not measured on a fill: a strong or distant color isn’t an elevation of the page', () => {
      expect(seen({ background: { ...page.background, emphasis: color('#3a383d'), raised: color('#b0b0b0') } })?.under?.surface).toBeUndefined();
    });
  });

  it('is named with its surface in the report', () => {
    const s = load({ background: { 1: color('#ffffff') }, badge: { info: { background: color('#0050b0', 0.1), text: color('#aaaaaa') } } });
    expect(fixPrompt(s).text).toContain('over `background.1` #ffffff');
  });
});

describe('the surfaces of a set', () => {
  it('are of the background’s own theme', () => {
    const of = pageSurfacesFor(['x.canvas.day', 'x.canvas.night', 'x.button.day.background', 'x.button.night.background', 'x.badge.dark.background']);
    expect(of('x.button.day.background').all).toEqual(['x.canvas.day']);
    expect(of('x.button.night.background').all).toEqual(['x.canvas.night']);
    expect(of('x.badge.dark.background').all).toEqual([]);
  });

  it('are never a status, a component, an inverse one or an overlay', () => {
    const ids = ['background.danger', 'button.background', 'background.inverse', 'backdrop', 'background.primary.weak', 'card.background.hover', 'text.a', 'text.b', 'text.c'];
    expect(pageSurfacesFor(ids)('badge.background').all).toEqual([]);
  });
});
