import { describe, expect, it } from 'vitest';
import { colorInfo } from '../src/color/format';
import { targetLabel, wcagGrade } from '../src/contrast/levels';
import { DEFAULT_SETTINGS } from '../src/model/defaults';
import { checkColors, levelOf } from '../src/semantic/pairs';
import { configText, settingsFrom, settingsFromConfig } from '../src/state/settings';

describe('the contrast level every theme must meet', () => {
  it('is standard unless chosen, and a saved WCAG AAA target reads as the enhanced level', () => {
    expect(DEFAULT_SETTINGS.contrastLevel).toBe('standard');
    expect(settingsFrom({}).contrastLevel).toBe('standard');
    expect(settingsFrom({ contrast: ['wcag-aaa'] })).toMatchObject({ contrast: ['wcag'], contrastLevel: 'enhanced' });
    expect(settingsFrom({ contrast: ['wcag-aa'] })).toMatchObject({ contrast: ['wcag'], contrastLevel: 'standard' });
    expect(settingsFrom({ contrastLevel: 'max' }).contrastLevel).toBe('standard');
  });

  it('is saved in the configuration file as its method names it, and read back', () => {
    const s = settingsFrom({ contrast: 'apca', contrastLevel: 'enhanced' });
    expect(JSON.parse(configText(s))).toMatchObject({ contrast: 'apca', contrastLevel: 'Lc 75' });
    expect(settingsFromConfig(configText(s), DEFAULT_SETTINGS)).toEqual(s);
    expect(JSON.parse(configText(DEFAULT_SETTINGS))).toMatchObject({ contrast: 'wcag', contrastLevel: 'AA' });
  });

  it('reads AA, AAA, Lc 60 and Lc 75, in any case and spacing, and the level names its method', () => {
    expect(settingsFrom({ contrast: 'wcag', contrastLevel: 'AAA' })).toMatchObject({ contrast: ['wcag'], contrastLevel: 'enhanced' });
    expect(settingsFrom({ contrastLevel: 'aa' })).toMatchObject({ contrast: ['wcag'], contrastLevel: 'standard' });
    expect(settingsFrom({ contrastLevel: 'Lc60' })).toMatchObject({ contrast: ['apca'], contrastLevel: 'standard' });
    expect(settingsFrom({ contrast: 'wcag', contrastLevel: 'LC 75' })).toMatchObject({ contrast: ['apca'], contrastLevel: 'enhanced' });
    // As version 0.2.0 wrote it: the level only, the method from contrast.
    expect(settingsFrom({ contrast: 'apca', contrastLevel: 'enhanced' })).toMatchObject({ contrast: ['apca'], contrastLevel: 'enhanced' });
    expect(settingsFromConfig('{"contrastLevel":"Lc 75"}', DEFAULT_SETTINGS)).toMatchObject({ contrast: ['apca'], contrastLevel: 'enhanced' });
  });

  it('can be raised by a theme, never lowered', () => {
    expect(levelOf('standard')).toBe('standard');
    expect(levelOf('standard', 'enhanced')).toBe('enhanced');
    expect(levelOf('enhanced', 'standard')).toBe('enhanced');
  });

  it('holds text to 7:1 at AAA, and UI parts to 3:1 at either level', () => {
    // #767676 on white is 4.54:1.
    const fg = colorInfo('#767676', true)!;
    const bg = colorInfo('#ffffff', true)!;
    expect(checkColors(fg, bg, 'text', ['wcag'], levelOf('standard')).pass).toBe(true);
    expect(checkColors(fg, bg, 'text', ['wcag'], levelOf('enhanced')).pass).toBe(false);
    expect(checkColors(fg, bg, 'ui', ['wcag'], levelOf('enhanced')).pass).toBe(true);
  });

  it('names each choice as its method does', () => {
    expect(targetLabel('wcag', 'standard')).toBe('WCAG 2.2 AA');
    expect(targetLabel('wcag', 'enhanced')).toBe('WCAG 2.2 AAA');
    expect(targetLabel('apca', 'standard')).toBe('APCA Lc 60');
    expect(targetLabel('apca', 'enhanced')).toBe('APCA Lc 75');
  });

  it('grades a ratio by WCAG 2.2: no AAA for UI parts', () => {
    expect(wcagGrade(7.1, 'text')).toBe('AAA');
    expect(wcagGrade(5, 'text')).toBe('AA');
    expect(wcagGrade(4.4, 'text')).toBe('Below AA');
    expect(wcagGrade(9, 'ui')).toBe('AA');
    expect(wcagGrade(2.9, 'ui')).toBe('Below AA');
  });
});
