import { afterEach, describe, expect, it } from 'vitest';
import { fixPrompt } from '../src/io/prompt';
import { DEFAULT_SETTINGS } from '../src/model/defaults';
import { addFiles, clearAll, store, updateSettings } from '../src/state/app';
import { configText, settingsFrom, settingsFromConfig } from '../src/state/settings';
import { issuesOf } from '../src/ui/findings';
import { loadText } from './helpers';

/** Fixed colors (`fixedColors` in the configuration file): only that each stays among the tokens holding values. */

const BLUE = '#0062ba';
const c = (hex: string, alpha?: number) => ({ colorSpace: 'srgb', components: [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255), ...(alpha === undefined ? {} : { alpha }) });
const ramp = (...hexes: string[]) => Object.fromEntries(hexes.map((x, i) => [String((i + 1) * 100), { $value: c(x) }]));
const set = (blue: object, semantic: object = { text: { $value: '{base.blue.200}' } }) => ({
  'base.tokens.json': { base: { $type: 'color', blue } },
  'semantic.tokens.json': { semantic: { $type: 'color', ...semantic } },
});
function load(files: Record<string, unknown>, fixedColors: Record<string, string>) {
  clearAll();
  updateSettings({ ...DEFAULT_SETTINGS, fixedColors });
  addFiles(Object.entries(files).map(([name, doc]) => loadText(JSON.stringify(doc), name)));
}
const missing = () => issuesOf(store.get()).filter((i) => i.code === 'tier-fixed-color');

afterEach(() => {
  clearAll();
  updateSettings(DEFAULT_SETTINGS);
});

describe('fixed colors', () => {
  it('pass at any step and under any name', () => {
    for (const blue of [ramp('#dbe9f7', BLUE, '#002b52'), ramp('#dbe9f7', '#7fb0dd', '#3f89cb', BLUE), { brand: { $value: c(BLUE) }, ...ramp('#dbe9f7', '#7fb0dd') }]) {
      load(set(blue), { 'Brand blue': BLUE });
      expect(missing()).toEqual([]);
    }
  });

  it('pass when written in another color space', () => {
    load(set({ ...ramp('#dbe9f7', '#7fb0dd'), 300: { $value: { colorSpace: 'oklch', components: [0.4958, 0.1567, 253.6] } } }), { 'Brand blue': 'oklch(0.496 0.157 253.6)' });
    expect(missing()).toEqual([]);
  });

  it('are found missing once no token holding values has them', () => {
    load(set(ramp('#dbe9f7', '#19579c', '#002b52')), { 'Brand blue': BLUE });
    expect(missing().map((i) => i.message)).toEqual(['Fixed color “Brand blue” (#0062ba) isn\'t among the base tokens, in any theme.']);
    const { text } = fixPrompt(store.get());
    expect(text).toMatch(/^Fixed colors, by this system’s settings: Brand blue \(#0062ba\)\./m);
    expect(text).toMatch(/\[tier-fixed-color\] \(1\)\n\nBasis: Required · Your settings fixedColors/);
  });

  it('don’t count when only a token above holds them, or at another opacity', () => {
    load(set(ramp('#dbe9f7', '#19579c'), { text: { $value: '{base.blue.200}' }, link: { $value: c(BLUE) } }), { 'Brand blue': BLUE });
    expect(missing()).toHaveLength(1);
    load(set({ ...ramp('#dbe9f7', '#19579c'), 300: { $value: c(BLUE, 0.5) } }), { 'Brand blue': BLUE });
    expect(missing()).toHaveLength(1);
  });

  it('need to be in one theme only, and are said missing once for all', () => {
    const files = (light: string) => ({
      'base.light.tokens.json': { base: { $type: 'color', blue: ramp('#dbe9f7', light) } },
      'base.dark.tokens.json': { base: { $type: 'color', blue: ramp('#002b52', '#7fb0dd') } },
    });
    load(files(BLUE), { 'Brand blue': BLUE });
    expect(store.get().themeModels.length).toBe(2);
    expect(missing()).toEqual([]);
    load(files('#19579c'), { 'Brand blue': BLUE });
    expect(missing()).toHaveLength(1);
    expect(missing()[0]!.themes).toBeUndefined();
  });

  it('change nothing else: every other finding stays as it was', () => {
    const files = set(ramp('#dbe9f7', '#7fb0dd', BLUE), { text: { $value: '{base.blue.200}' }, background: { $value: '{base.blue.100}' } });
    const findings = () => fixPrompt(store.get()).entries;
    load(files, {});
    const without = findings();
    expect(without.length).toBeGreaterThan(0);
    load(files, { 'Brand blue': BLUE, 'Text blue': '#7fb0dd' });
    expect(findings()).toEqual(without);
  });

  it('say when one isn’t a color, instead of passing it', () => {
    load(set(ramp(BLUE)), { 'Brand blue': '#0062bg' });
    expect(missing()[0]!.message).toContain('isn\'t a color DTsanity can read');
  });

  it('come from the configuration file, go back into it, and end with the set', () => {
    const s = settingsFromConfig(`{ "fixedColors": { "Brand blue": "${BLUE}" } }`, settingsFrom({}))!;
    expect(s.fixedColors).toEqual({ 'Brand blue': BLUE });
    expect(settingsFromConfig(configText(s), DEFAULT_SETTINGS)).toEqual(s);
    expect(configText(DEFAULT_SETTINGS)).not.toContain('fixedColors');
    updateSettings(s);
    clearAll();
    expect(store.get().settings.fixedColors).toEqual({});
  });
});
