import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import { computeColor } from '../src/color/computed';
import { formatColor } from '../src/color/format';
import { isLoadError, parseSource } from '../src/io/load';
import { DEFAULT_SETTINGS } from '../src/model/defaults';
import type { SourceFile } from '../src/model/types';
import { addFiles, clearAll, store, updateSettings } from '../src/state/app';
import { baselineOf, changeCounts, changes, compare, hasChanges, unreadBefore } from '../src/state/compare';
import { pairsOf } from '../src/state/pairs';
import { fixPrompt } from '../src/io/prompt';
import { isBaseColor } from '../src/palette/detect';
import { leadsTo } from '../src/semantic/pairs';

/** Colors written as a formula over other tokens: read where legacy formats are accepted, and always in the comparison's original. */

const SETTINGS = { ...DEFAULT_SETTINGS, acceptLegacy: true };
const load = (name: string, text: string): SourceFile => {
  const r = parseSource({ name, text, origin: 'file' }, SETTINGS);
  if (isLoadError(r)) throw new Error(r.message);
  return r;
};
const start = (now: string, before: string) => {
  clearAll();
  updateSettings(SETTINGS);
  addFiles([load('tokens.json', now)]);
  store.set({ baseline: baselineOf('before', [{ name: 'tokens.json', text: before }], SETTINGS) });
  return compare(store.get());
};

describe('a formula, its references replaced', () => {
  it.each([
    ['hsla(212, 100%, 47%, 1)', '#0070f0'],
    ['hsla(212, 100%, (47% - 21%), 1)', '#003e85'],
    // Below nothing is nothing, as in CSS.
    ['hsla(0, 0%, 47% - 100%, 0.7)', '#000000'],
    ['rgb(calc(10 * 2), 20, 40 / 2)', '#141414'],
    ['oklch(from #0070f2 l c h / 0.5)', '#0070f2'],
  ])('%s', (text, hex) => expect(computeColor(text)?.hex).toBe(hex));

  it('sets the alpha, once', () => {
    expect(computeColor('hsla(0, 0%, 47% - 100%, 0.7)')?.alpha).toBe(0.7);
    expect(computeColor('oklch(from #0070f2 l c h / 50%)')?.alpha).toBe(0.5);
    expect(computeColor('hsla(212, 100%, 47%, (0.5 + 0.5))')?.alpha).toBeUndefined();
  });

  it.each(['hsla(212, 100%, 47% - 5, 1)', 'hsla(212, 100%, 47% / 0, 1)', 'hsla(212, 100%)', 'oklch(from #0070f2 calc(l - 0.1) c h)', 'darken(#fff, 10%)', 'rgb(1 2 (3 - 1))'])('is never guessed: %s', (text) =>
    expect(computeColor(text)).toBeUndefined(),
  );
});

describe('a set that writes its colors as formulas', () => {
  const parts = (l: string) => ({ h: { value: '212', type: 'internal' }, s: { value: '100%', type: 'internal' }, l: { value: l, type: 'internal' }, dark: { value: '{part.l} - 21%', type: 'internal' } });
  const formula = (l: string) => `hsla({part.h}, {part.s}, {part.${l}}, 1)`;
  const set = (text: string, background = '#ffffff', l = '47%') => JSON.stringify({ part: parts(l), color: { text: { default: { value: text, type: 'color' } }, background: { default: { value: background, type: 'color' } } } });

  beforeEach(() => clearAll());

  it('shows the colors it had beside the fixed ones, pairs included', () => {
    const c = start(set('#003e85'), set(formula('dark')));
    expect(formatColor(c.before.color('color.text.default', 0)!, 'hex').text).toBe('#003e85');
    expect(c.before.pairs.map((p) => p.id)).toEqual(c.after.pairs.map((p) => p.id));
    expect(c.before.pairs).toHaveLength(1);
    // The same color, written another way.
    expect(hasChanges(store.get())).toBe(true);
    expect(changes(c)).toEqual([]);
  });

  it('counts a formula nobody touched as no change, and one with another color as one', () => {
    expect(changes(start(set(formula('dark'), '#fafafa'), set(formula('dark')))).map((x) => x.id)).toEqual(['color.background.default']);
    expect(changeCounts(changes(start(set(formula('l')), set(formula('dark')))))).toEqual({ different: 1, oneSided: 0 });
  });

  it('is measured by the checks with legacy formats on, and still reported as no DTCG value', () => {
    clearAll();
    updateSettings(SETTINGS);
    addFiles([load('tokens.json', set(formula('l'), '#0a5fd0'))]);
    const s = store.get();
    expect(pairsOf(s).rows.map((r) => [r.pair.fg, r.pass])).toEqual([['color.text.default', false]]);
    expect(s.model.issues.some((i) => i.code === 'legacy-conversion' && i.target === 'color.text.default')).toBe(true);
    // Calculated from other tokens: neither a raw value nor a reference, so no step of a scale and no tier finding of its own.
    const t = s.model.tokens.get('color.text.default')!;
    expect([t.refs, t.computedFrom]).toEqual([[], ['part.h', 'part.s', 'part.l']]);
    expect(isBaseColor(t)).toBe(false);
    expect(s.model.issues.filter((i) => i.target === t.id && i.code.startsWith('tier-'))).toEqual([]);
    // The channels lead to it, so it is never offered to them as a reference.
    expect(leadsTo(s.model, 'part.l')).toContain('color.text.default');
    expect(fixPrompt(s, undefined, { appendix: false }).text).toContain('`color.text.default` is calculated from `part.h`, `part.s`, `part.l`');
  });

  it('is left as text with legacy formats off', () => {
    clearAll();
    updateSettings({ ...SETTINGS, acceptLegacy: false });
    addFiles([load('tokens.json', JSON.stringify({ part: { l: { $value: '47%', $type: 'string' } }, color: { text: { $type: 'color', $value: 'hsla(212, 100%, {part.l}, 1)' } } }))]);
    expect(store.get().model.tokens.get('color.text')).toMatchObject({ value: 'hsla(212, 100%, {part.l}, 1)' });
    expect(store.get().model.tokens.get('color.text')!.computedFrom).toBeUndefined();
  });

  it('says how many originals have no color to show, where one leads nowhere', () => {
    expect(unreadBefore(start(set('#003e85'), set('hsla({part.h}, {part.s}, {part.gone}, 1)')))).toBe(1);
    expect(unreadBefore(start(set('#003e85'), set('hsla({part.h}, {part.s}, {part.dark}, {color.text.default})')))).toBe(1);
  });

  it('reads every color of a published set made this way, and finds no change against itself', () => {
    const text = readFileSync('samples/sap-horizon/sap_horizon.json', 'utf8');
    const c = start(text, text);
    expect(c.before.pairs.length).toBeGreaterThan(100);
    expect(changes(c)).toEqual([]);
    expect(formatColor(c.before.color('Main.sapBrandColor', 0)!, 'hex').text).toBe('#0070f2');
  }, 60_000);
});
