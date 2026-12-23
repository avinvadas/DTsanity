import { beforeEach, describe, expect, it } from 'vitest';
import { modified, modifierText, type Modifier } from '../src/color/modify';
import { fixPrompt } from '../src/io/prompt';
import { isLoadError, parseSource } from '../src/io/load';
import { DEFAULT_SETTINGS } from '../src/model/defaults';
import type { DtcgColor } from '../src/color/dtcg';
import { addFiles, clearAll, store, updateSettings } from '../src/state/app';
import { baselineOf, changeCounts, changes, compare } from '../src/state/compare';
import { pairsOf } from '../src/state/pairs';

/** Tokens Studio's color modifiers, kept beside a value and applied by the build. */

const modify = (type: string, value: string, extra: Record<string, unknown> = {}) => ({ 'studio.tokens': { modify: { type, value, space: 'lch', ...extra } } });
const load = (tokens: unknown, acceptLegacy = true) => {
  const settings = { ...DEFAULT_SETTINGS, acceptLegacy };
  const r = parseSource({ name: 'tokens.json', text: JSON.stringify(tokens), origin: 'file' }, settings);
  if (isLoadError(r)) throw new Error(r.message);
  clearAll();
  updateSettings(settings);
  addFiles([r]);
  return store.get();
};
const value = (id: string) => store.get().model.tokens.get(id)?.value as DtcgColor;
const srgb = (hex: string, c: number) => ({ colorSpace: 'srgb', components: [c, c, c], hex });
const set = (muted: Record<string, unknown>, more: Record<string, unknown> = {}) => ({
  color: { $type: 'color', ink: { $value: srgb('#111111', 0.0667) }, background: { default: { $value: srgb('#ffffff', 1) } }, text: { muted: { $value: '{color.ink}', ...muted } }, ...more },
});

beforeEach(() => clearAll());

describe('the color a modifier gives', () => {
  // As @tokens-studio/sd-transforms 2.0.3 gives them (its color-modifiers, run on the same input).
  const m = (type: Modifier['type'], amount: number, space = 'srgb', color?: DtcgColor): Modifier => ({ type, amount, space, ...(color ? { color } : {}) });
  it('keeps every part but the alpha', () => expect(modified('#00811f', m('alpha', 0.3, 'lch'))).toMatchObject({ hex: '#00811f', alpha: 0.3 }));
  it('moves each channel toward white or black', () => {
    expect(modified('#808080', m('lighten', 0.5))?.components[0]).toBeCloseTo(0.751, 3);
    expect(modified('#808080', m('darken', 0.5))?.components[0]).toBeCloseTo(0.251, 3);
  });
  it('moves lightness, and chroma with it, in LCH', () => expect(modified('#808080', m('darken', 0.5, 'lch'))?.components[0]).toBeCloseTo(26.79, 1));
  it('mixes', () => expect(modified('#000000', m('mix', 0.25, 'srgb', { colorSpace: 'srgb', components: [1, 1, 1] }))?.components).toEqual([0.25, 0.25, 0.25]));
  it('is named in words', () => expect([modifierText(m('alpha', 0.3)), modifierText(m('darken', 0.2))]).toEqual(['opacity 30%', '20% darker']));
});

describe('a modifier in a file', () => {
  it('is measured: text at 30% opacity is not solid text', () => {
    const row = () => pairsOf(store.get()).rows.find((r) => r.pair.fg === 'color.text.muted')!;
    load(set({}));
    expect(row().pass).toBe(true);
    const s = load(set({ $extensions: modify('alpha', '0.3') }));
    expect(row().pass).toBe(false);
    expect(fixPrompt(s).text).toContain('`color.text.muted` (modifier: opacity 30%) → `color.ink`');
  });

  it('is left alone with legacy formats off', () => {
    load(set({ $extensions: modify('alpha', '0.3') }), false);
    expect(value('color.text.muted').alpha).toBeUndefined();
  });

  it('follows references in its amount and its color, and carries on to tokens that point at it', () => {
    load({
      ...set({ $extensions: modify('alpha', '{fade} ') }, { soft: { $value: '{color.text.muted}' }, mixed: { $value: '{color.ink}', $extensions: modify('mix', '0.5', { space: 'srgb', color: '{color.background.default} ' }) } }),
      fade: { $type: 'other', $value: '40%' },
    });
    expect(value('color.text.muted').alpha).toBe(0.4);
    expect(value('color.soft').alpha).toBe(0.4);
    expect(value('color.mixed').components[0]).toBeCloseTo(0.533, 2);
  });

  it.each([
    ['an amount that leads nowhere', modify('alpha', '{gone}')],
    ['a color that leads back', modify('mix', '0.5', { color: '{color.text.muted}' })],
    ['a space it does not know', modify('alpha', '0.3', { space: 'cmyk' })],
    ['a percentage, which Tokens Studio does not read', modify('alpha', '30%')],
  ])('that can’t be told leaves the color, and reports nothing: %s', (_, ext) => {
    const plain = load(set({})).model.issues.map((i) => i.message);
    expect(load(set({ $extensions: ext })).model.issues.map((i) => i.message)).toEqual(plain);
    expect(value('color.text.muted').hex).toBe('#111111');
  });

  it('is never applied twice by a fix that writes the value', () => {
    const s = load({ blue: { $type: 'color', 100: { $value: srgb('#333333', 0.2) }, 200: { $value: '{blue.100}', $extensions: modify('alpha', '0.5') } } });
    const fix = s.model.issues.find((i) => i.fix?.label === 'Write the value instead')?.fix;
    if (!fix || !('edits' in fix)) throw new Error('no fix offered');
    const written = (fix.edits![0] as { value: unknown }).value;
    expect(written).toMatchObject({ hex: '#333333' });
    expect(written).not.toHaveProperty('alpha');
    expect(value('blue.200').alpha).toBe(0.5);
  });

  it('is the same on both sides of the comparison, whatever the setting', () => {
    for (const legacy of [true, false]) {
      const tokens = set({ $extensions: modify('alpha', '0.3') });
      const s = load(tokens, legacy);
      store.set({ baseline: baselineOf('before', [{ name: 'tokens.json', text: JSON.stringify(tokens) }], s.settings) });
      expect(changeCounts(changes(compare(store.get())))).toMatchObject({ different: 0 });
    }
  });
});
