import { afterEach, describe, expect, it } from 'vitest';
import { fixPrompt } from '../src/io/prompt';
import { isMetaFile } from '../src/model/format';
import { DEFAULT_SETTINGS } from '../src/model/defaults';
import { detectPairs } from '../src/semantic/pairs';
import { addFiles, clearAll, store, updateSettings } from '../src/state/app';
import { pairsOf } from '../src/state/pairs';
import { configText, isConfigSource, isPairList, settingsFrom, settingsFromConfig, withPairLists, withSetLists } from '../src/state/settings';
import { issuesOf } from '../src/ui/findings';
import { loadText } from './helpers';

/** Text for colored fills: what its name says about where it sits, and the pairs a configuration file lists. */

const c = (hex: string) => ({ $value: { colorSpace: 'srgb', components: [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) } });
const on = (ids: string[], fg: string, ...rest: [ReadonlySet<string>?, ReadonlyMap<string, string>?, object?]) => detectPairs(ids, ...rest).filter((p) => p.fg === fg).map((p) => p.bg);

describe('text for colored fills, by name', () => {
  const page = ['background.default', 'background.subtle', 'background.brand'];

  it('is never tried on the page when no fill is named for it', () => {
    for (const fg of ['text.inverse', 'text.inverted', 'text.reversed', 'text.knockout', 'text.brand.inverse', 'icon.inverse', 'border.inverse', 'link.inverse.hover']) expect([fg, on([...page, fg], fg)]).toEqual([fg, []]);
  });

  it('sits on the inverse background where there is one, ranked or not, but not when named for another color', () => {
    const ids = [...page, 'background.inverse', 'text.inverse', 'text.secondary.inverse', 'border.inverse', 'text.warning.inverse'];
    for (const fg of ['text.inverse', 'text.secondary.inverse']) expect([fg, on(ids, fg)]).toEqual([fg, ['background.inverse']]);
    // An inverse border may as well be the page's strongest: nothing to infer.
    for (const fg of ['text.warning.inverse', 'border.inverse']) expect([fg, on(ids, fg)]).toEqual([fg, []]);
  });

  it('sits on the color it is named with as a couple', () => {
    const flat = ['background', 'foreground', 'primary', 'primary-foreground', 'palette.error.main', 'palette.error.contrastText'];
    expect(on(flat, 'primary-foreground')).toEqual(['primary']);
    expect(on(flat, 'palette.error.contrastText')).toEqual(['palette.error.main']);
    expect(on(flat, 'foreground')).toEqual(['background']);
    // Text in the brand's color, not text on it.
    expect(on(['background', 'brand', 'brand-text'], 'brand-text')).toEqual(['background']);
  });

  it('sits on the fill its name spells out, not on a lighter surface of the same role', () => {
    const ids = ['color-bg', 'color-bg-fill-critical', 'color-bg-surface-critical', 'color-text-critical-on-bg-fill'];
    expect(on(ids, 'color-text-critical-on-bg-fill')).toEqual(['color-bg-fill-critical']);
  });

  it('takes only words that say inversion: emphasis, strength, contrast or white don’t', () => {
    for (const fg of ['text.emphasis', 'text.brand.emphasis', 'text.strong', 'text.bold', 'text.contrast', 'brand.contrastText', 'text.white', 'icon.emphasis']) expect(on([...page, 'background.inverse', fg], fg), fg).toContain('background.default');
    for (const fg of ['text.emphasis', 'text.white']) expect(on([...page, 'background.inverse', fg], fg), fg).not.toContain('background.inverse');
  });

  it('leaves ordinary text where it was, high-contrast text included', () => {
    for (const fg of ['text.default', 'text.brand', 'text.negative', 'text.high-contrast-text']) expect(on([...page, fg], fg).length, fg).toBeGreaterThan(0);
  });
});

const FILES = (negative = '#ffffff') => ({
  'base.tokens.json': { base: { $type: 'color', white: c('#ffffff'), snow: c(negative), ink: c('#1a1a1a'), gray: c('#b5b5b5'), blue: c('#0b3d91'), sky: c('#7fb8ff') } },
  'semantic.tokens.json': {
    semantic: {
      $type: 'color',
      text: { default: { $value: '{base.ink}' }, negative: { $value: '{base.snow}' }, quiet: { $value: '{base.gray}' } },
      background: { default: { $value: '{base.white}' }, brand: { $value: '{base.blue}' }, promo: { $value: '{base.sky}' } },
    },
  },
});
const load = (pairs: unknown, files: Record<string, unknown> = FILES()) => {
  clearAll();
  updateSettings(settingsFrom({ ...DEFAULT_SETTINGS, pairs }));
  addFiles(Object.entries(files).map(([name, doc]) => loadText(JSON.stringify(doc), name)));
};
const rows = (fg: string) => pairsOf(store.get()).rows.filter((r) => r.pair.fg === `semantic.text.${fg}`).map((r) => [r.pair.bg.replace('semantic.background.', ''), r.pass, r.pair.source]);
const notFound = () => issuesOf(store.get()).filter((i) => i.code === 'pair-not-found').map((i) => i.message);
const pair = (foreground: string, background: string | string[], use?: string) => ({ foreground: `semantic.text.${foreground}`, background: [background].flat().map((b) => `semantic.background.${b}`), ...(use ? { use } : {}) });

afterEach(() => {
  clearAll();
  updateSettings(DEFAULT_SETTINGS);
});

describe('“negative”', () => {
  it('is a status whatever its color, so it is tried on the page unless it is listed', () => {
    for (const color of ['#f5f5f5', '#ff9b9b']) {
      load([], FILES(color));
      expect(rows('negative'), color).toEqual([['default', false, 'name']]);
    }
    load([pair('negative', 'brand')]);
    expect(rows('negative')).toEqual([['brand', true, 'list']]);
  });
});

describe('pairs listed in the settings', () => {
  it('are checked whatever their names say, and flagged when they fail', () => {
    load([pair('negative', ['brand', 'promo'])]);
    expect(rows('negative')).toEqual([['brand', true, 'list'], ['promo', false, 'list']]);
    expect(fixPrompt(store.get()).text).toMatch(/`semantic\.text\.negative` on `semantic\.background\.promo` \(text, used together by this system’s settings\)/);
  });

  it('stand where a guess would, and leave a match by name in place', () => {
    load([]);
    expect(rows('quiet')).toEqual([['default', false, 'name']]);
    load([pair('quiet', 'brand')]);
    expect(rows('quiet')).toEqual([['brand', true, 'list']]);
    load([pair('default', 'promo')]);
    expect(rows('default')).toEqual([['default', true, 'name'], ['promo', true, 'list']]);
  });

  it('change no other pair', () => {
    const others = () => pairsOf(store.get()).rows.filter((r) => !r.pair.fg.endsWith('negative'));
    load([]);
    const before = others();
    load([pair('negative', 'brand')]);
    expect(others()).toEqual(before);
  });

  it('can name colors of any tier, in braces too, and say what the foreground is used as', () => {
    load([{ foreground: '{base.gray}', background: 'base.blue', use: 'ui' }]);
    const row = pairsOf(store.get()).rows.find((r) => r.pair.fg === 'base.gray')!;
    expect([row.pair.bg, row.pair.kind, row.pass]).toEqual(['base.blue', 'ui', true]);
  });

  it('say when one can’t be checked, once for each name', () => {
    load([pair('negativ', ['brand', 'promo']), { foreground: 'semantic.text.default' }]);
    expect(notFound()).toHaveLength(2);
    expect(notFound()[0]).toContain('“semantic.text.negativ”');
    expect(notFound()[1]).toContain('can\'t be read');
  });

  it('come from the configuration file or a list of their own, go back into the file, and end with the set', () => {
    const own = settingsFromConfig(JSON.stringify({ pairs: [pair('negative', ['brand', 'promo'], 'text')] }), DEFAULT_SETTINGS)!;
    expect(own.pairs).toHaveLength(2);
    expect(settingsFromConfig(configText(own), DEFAULT_SETTINGS)).toEqual(own);
    const list = { name: 'used-together.json', text: JSON.stringify({ pairs: [pair('negative', 'brand'), pair('default', 'promo')] }) };
    expect([isPairList(list), isConfigSource(list), isMetaFile(loadText(list.text, list.name))]).toEqual([true, true, true]);
    expect(withPairLists(own, [list]).pairs).toHaveLength(3);
    updateSettings(own);
    clearAll();
    expect(store.get().settings.pairs).toEqual([]);
  });

  it('are read again from the files, other settings left as they are', () => {
    const now = settingsFrom({ ...DEFAULT_SETTINGS, contrast: 'apca', pairs: [pair('quiet', 'brand')] });
    const files = [{ name: 'dtsanity.config.json', text: JSON.stringify({ contrast: 'wcag', pairs: [pair('default', 'promo')] }) }, { name: 'list.json', text: JSON.stringify({ pairs: [pair('negative', 'brand')] }) }];
    const after = withSetLists(now, files);
    expect(after.contrast).toEqual(now.contrast);
    expect(after.pairs.map((p) => 'fg' in p && p.fg)).toEqual(['semantic.text.default', 'semantic.text.negative']);
    expect(withSetLists(now, []).pairs).toEqual([]);
  });

  it('don’t take a group of tokens called “pairs” for a list', () => {
    const text = JSON.stringify({ pairs: { $type: 'color', a: c('#ffffff') } });
    expect([isPairList({ text }), isConfigSource({ name: 't.json', text }), isMetaFile(loadText(text, 't.json'))]).toEqual([false, false, false]);
  });
});
