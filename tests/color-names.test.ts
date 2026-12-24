import { afterEach, describe, expect, it } from 'vitest';
import { isLoadError, parseSource } from '../src/io/load';
import { DEFAULT_SETTINGS } from '../src/model/defaults';
import { addFiles, clearAll, store, updateSettings } from '../src/state/app';
import { colorInfo } from '../src/color/format';
import { cssToDtcg } from '../src/color/dtcg';
import { tokenColor } from '../src/semantic/pairs';
import { issuesOf } from '../src/ui/findings';
import { hueMismatch } from '../src/validate/hue';
import { loadText } from './helpers';

/** Names that say one color over a value that shows another. */

const wrong = (id: string, css: string) => {
  const { h, c } = colorInfo(cssToDtcg(css))!.oklch;
  return hueMismatch(id, h, c);
};
function found(tokens: Record<string, string>, name = 't.tokens.json') {
  clearAll();
  updateSettings({ ...DEFAULT_SETTINGS });
  const doc = { color: { $type: 'color', ...Object.fromEntries(Object.entries(tokens).map(([k, v]) => [k, { $value: v.startsWith('{') ? v : cssToDtcg(v) }])) } };
  addFiles([loadText(JSON.stringify(doc), name)]);
  return issuesOf(store.get()).filter((i) => i.code === 'tier-color-name').map((i) => i.target);
}

afterEach(() => {
  clearAll();
  updateSettings(DEFAULT_SETTINGS);
});

describe('color names against their hue', () => {
  it('finds a color that is clearly another than its name says', () => {
    expect(wrong('palette-red-80', 'rgba(2, 99, 224, 0.9)')).toEqual({ word: 'red', looks: 'blue' });
    expect(wrong('palette-yellow-10', '#541914')).toMatchObject({ word: 'yellow' });
    expect(wrong('palette-blue-60-transparent-70', '#4a0b0b')).toMatchObject({ word: 'blue' });
    expect(wrong('greenBright', '#d41f8a')).toMatchObject({ word: 'green' });
  });

  it('leaves the range a color word is used for alone', () => {
    for (const [id, css] of [['blue', '#4b3fd1'], ['blue', '#0aa5d8'], ['red', '#e0195f'], ['green', '#8bc34a'], ['purple', '#5b3df5'], ['pink', '#f77b6b'], ['orange', '#c35323']] as const) expect(wrong(id, css), `${id} ${css}`).toBeUndefined();
  });

  it('leaves near-grays, colors that go with the one named, two-color names and other words alone', () => {
    expect(wrong('blue.05', '#f7f5f2')).toBeUndefined();
    expect(wrong('on-red', '#0263e0')).toBeUndefined();
    expect(wrong('fuchsia-teal.50', '#c0267e')).toBeUndefined();
    expect(wrong('reduced.sky', '#d41f1f')).toBeUndefined();
  });

  it('leaves a scale that bends step by step, but not a step that breaks out of it', () => {
    expect(found({ 'yellow-300': '#ffdd35', 'yellow-800': '#6b2f00', 'yellow-900': '#4a1d08' })).toEqual([]);
    expect(found({ 'yellow-300': '#ffdd35', 'yellow-800': '#7a5200', 'yellow-900': '#4a0b0b' })).toEqual(['color.yellow-900']);
  });

  it('is said once, where the color is written, and not in themes made for color blindness', () => {
    expect(found({ red: '#0263e0', 'red-text': '{color.red}' })).toEqual(['color.red']);
    expect(found({ blue: '#0263e0', 'red-text': '{color.blue}' })).toEqual(['color.red-text']);
    expect(found({ green: '#0263e0' }, 'dark-deuteranopia.tokens.json')).toEqual([]);
  });
});

describe('older files with colors that have no type', () => {
  it('reads a whole color function as a color, but not a word or a formula', () => {
    clearAll();
    const settings = { ...DEFAULT_SETTINGS, policy: { 'legacy-format': 'off' as const }, acceptLegacy: true };
    updateSettings(settings);
    const doc = { a: { value: 'rgba(2, 99, 224, 0.7)' }, b: { value: 'hsl(210 50% 40%)' }, c: { value: 'red' }, d: { value: 'rgba({x}, 0.5)' }, e: { value: 'rgba(nothing)' } };
    const file = parseSource({ name: 'old.json', text: JSON.stringify(doc), origin: 'file' }, settings);
    if (isLoadError(file)) throw new Error(file.message);
    addFiles([file]);
    const { tokens } = store.get().model;
    expect([...tokens.values()].filter((t) => tokenColor(t, true)).map((t) => t.id)).toEqual(['a', 'b']);
    expect(tokens.get('a')!.type).toBe('color');
    expect(['c', 'd', 'e'].map((id) => tokens.get(id)!.type)).toEqual([undefined, undefined, undefined]);
  });
});
