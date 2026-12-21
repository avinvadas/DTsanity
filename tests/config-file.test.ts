import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/model/defaults';
import { configText, isConfigSource, settingsFrom, settingsFromConfig } from '../src/state/settings';

describe('the configuration file', () => {
  it('saves the settings in the shape it reads them back', () => {
    // "error", as earlier versions named "alert", is read as "alert".
    const s = settingsFrom({ ...DEFAULT_SETTINGS, contrast: ['wcag'], cvdDistance: 0.2, policy: { 'scale-hue-drift': 'off', 'contrast-border': 'error' } });
    const text = configText(s);
    expect(JSON.parse(text)).toMatchObject({ contrast: 'wcag', cvdDistance: 0.2, policy: { 'scale-hue-drift': 'off', 'contrast-border': 'alert' } });
    expect(settingsFromConfig(text, DEFAULT_SETTINGS)).toEqual(s);
  });

  it('applies what a file states over the current settings, and nothing for a file that isn’t an object', () => {
    const current = settingsFrom({ ...DEFAULT_SETTINGS, gamut: 'p3' });
    const got = settingsFromConfig('{ "policy": { "scale-hue-drift": "off" } }', current)!;
    expect(got.gamut).toBe('p3');
    expect(got.policy['scale-hue-drift']).toBe('off');
    expect(settingsFromConfig('not json', current)).toBeUndefined();
    expect(settingsFromConfig('[1, 2]', current)).toBeUndefined();
  });

  it('is recognised by its name, as saved again, or by holding only settings', () => {
    expect(isConfigSource({ name: 'dtsanity.config.json', text: '' })).toBe(true);
    expect(isConfigSource({ name: 'dtsanity.config (1).json', text: '' })).toBe(true);
    expect(isConfigSource({ name: 'my settings.json', text: '{ "gamut": "p3", "policy": {} }' })).toBe(true);
    expect(isConfigSource({ name: 'tokens.json', text: '{ "color": { "$value": "#fff" } }' })).toBe(false);
    expect(isConfigSource({ name: 'tokens.json', text: '{}' })).toBe(false);
  });
});
