import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, loadSettings, saveSettings, settingsFromConfig } from '../src/state/settings';
import { addFiles, clearAll, store, updateSettings } from '../src/state/app';
import { loadText } from './helpers';

/**
 * Every page load starts with every check at its own level: levels changed in
 * What to check last until the page is reloaded, and a configuration file
 * loaded with the tokens is what sets them for longer.
 */

const KEY = 'dtsanity:settings:v1';
const g = globalThis as Record<string, unknown>;

beforeEach(() => {
  const data = new Map<string, string>();
  g.document = {};
  g.localStorage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => data.set(k, v) };
});
afterEach(() => {
  delete g.document;
  delete g.localStorage;
});

const OFF = { 'contrast-text': 'off', 'contrast-ui': 'off', 'legacy-format': 'off' } as const;

describe('what is checked, on a page load', () => {
  it('starts with every check on, whatever was turned off before', () => {
    saveSettings({ ...DEFAULT_SETTINGS, contrast: ['apca'], acceptLegacy: true, policy: OFF });
    const s = loadSettings();
    expect(s.policy).toEqual({});
    expect(s.acceptLegacy).toBe(false);
    // Other preferences are still remembered.
    expect(s.contrast).toEqual(['apca']);
  });

  it('leaves levels saved by earlier versions behind', () => {
    (g.localStorage as Storage).setItem(KEY, JSON.stringify({ contrast: ['apca'], acceptLegacy: true, policy: OFF }));
    expect(loadSettings()).toMatchObject({ policy: {}, acceptLegacy: false, contrast: ['apca'] });
  });

  it('takes the levels a configuration file sets', () => {
    const s = settingsFromConfig(JSON.stringify({ policy: { 'contrast-text': 'off' } }), loadSettings());
    expect(s?.policy).toEqual({ 'contrast-text': 'off' });
  });

  it('keeps the levels set in the session when more files are added, or the files are cleared', () => {
    clearAll();
    updateSettings({ ...DEFAULT_SETTINGS, policy: { 'contrast-text': 'off' } });
    const file = (name: string) => loadText(JSON.stringify({ color: { $type: 'color', text: { default: { $value: '#777777' } } } }), name);
    addFiles([file('a.json')]);
    addFiles([file('b.json')]);
    expect(store.get().settings.policy).toEqual({ 'contrast-text': 'off' });
    clearAll();
    expect(store.get().settings.policy).toEqual({ 'contrast-text': 'off' });
    updateSettings({ ...DEFAULT_SETTINGS });
  });
});
