import { beforeEach, describe, expect, it } from 'vitest';
import { addFiles, clearAll, store, updateSettings } from '../src/state/app';
import { changedOf, otherChanges, changesShown, onlyChanges, sameValue } from '../src/state/changed';
import { baselineOf } from '../src/state/compare';
import { loadText } from './helpers';
import { SETTINGS } from './oracle/samples';

const hex = (h: string) => ({ $value: { colorSpace: 'srgb', components: [0, 1, 2].map((i) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16) / 255) } });
const set = (red: string, page = '#ffffff', size = 4) => ({
  color: {
    $type: 'color',
    red: { 80: hex(red) },
    gray: { 90: hex('#222222') },
    background: { default: hex(page), error: { $value: '{color.red.80}' } },
    text: { default: { $value: '{color.gray.90}' }, error: { $value: '{color.red.80}' } },
  },
  shadow: { error: { $type: 'shadow', $value: { color: '{color.red.80}', offsetX: { value: 0, unit: 'px' }, offsetY: { value: 0, unit: 'px' }, blur: { value: 0, unit: 'px' }, spread: { value: 1, unit: 'px' } } } },
  space: { sm: { $type: 'dimension', $value: { value: size, unit: 'px' } }, md: { $type: 'dimension', $value: { value: 8, unit: 'px' } } },
});
const load = (before: object, after: object) => {
  store.set({ baseline: baselineOf('before', [{ name: 'tokens.json', text: JSON.stringify(before) }], SETTINGS) });
  addFiles([loadText(JSON.stringify(after), 'tokens.json')]);
};

describe('what changed', () => {
  beforeEach(() => {
    clearAll();
    onlyChanges.set({ on: false });
    updateSettings(SETTINGS);
  });

  it('is every token that comes out different, through references and inside shadows', () => {
    load(set('#750c0c'), set('#0263e0', '#ffffff', 5));
    expect([...changedOf(store.get()).tokens.keys()].sort()).toEqual(['color.background.error', 'color.red.80', 'color.text.error', 'shadow.error', 'space.sm']);
  });

  it('is every pair drawn in another color, and no other', () => {
    const pair = (muted: string) => ({ color: { $type: 'color', background: { default: hex('#ffffff') }, text: { default: hex('#222222'), muted: hex(muted) } } });
    load(pair('#555555'), pair('#666666'));
    expect([...changedOf(store.get()).pairs]).toEqual(['color.text.muted|color.background.default']);
  });

  it('is nothing where values are only written another way', () => {
    const plain = (type: boolean) => ({ a: { ...(type ? { $type: 'color' } : {}), $value: '#750c0c' }, b: { ...(type ? { $type: 'color' } : {}), $value: 'rgba(0, 0, 0, 0.5)' } });
    store.set({ baseline: baselineOf('before', [{ name: 'tokens.json', text: JSON.stringify(plain(true)) }], { ...SETTINGS, acceptLegacy: true }) });
    updateSettings({ ...SETTINGS, acceptLegacy: true });
    addFiles([loadText(JSON.stringify(plain(true)).replace('#750c0c', '#750C0C'), 'tokens.json')]);
    expect(changedOf(store.get())).toEqual({ tokens: new Map(), pairs: new Set(), gone: [] });
  });

  it('is shown alone only when asked for, and where there is any', () => {
    load(set('#750c0c'), set('#0263e0'));
    const some = () => ({ n: 1, total: 9, what: 'token' });
    expect(changesShown(store.get(), some)).toBeUndefined();
    onlyChanges.set({ on: true });
    expect(changesShown(store.get(), some)?.tokens.has('color.red.80')).toBe(true);
    expect(changesShown(store.get(), () => ({ ...some(), n: 0 }))).toBeUndefined();
    onlyChanges.set({ on: false });
  });

  it('is not a value a fix only wrote as the format does', () => {
    const px = (value: number) => ({ value, unit: 'px' });
    const was = { gap: { $type: 'dimension', $value: 320 }, grow: { $type: 'number', $value: '110%' }, font: { $type: 'fontFamily', $value: "'Mona Sans', Arial" }, style: { $type: 'typography', $value: { fontSize: '60', fontWeight: 'Medium', lineHeight: '130%', letterSpacing: '-1%', textCase: 'uppercase' } }, kept: { $type: 'dimension', $value: '4px' } };
    const now = { gap: { $type: 'dimension', $value: px(320) }, grow: { $type: 'number', $value: 1.1 }, font: { $type: 'fontFamily', $value: ['Mona Sans', 'Arial'] }, style: { $type: 'typography', $value: { fontSize: px(60), fontWeight: 'medium', lineHeight: 1.3, letterSpacing: '-1%' }, $extensions: { 'com.dtsanity.legacy': { valueProps: { textCase: 'uppercase' } } } }, kept: { $type: 'dimension', $value: px(5) } };
    load(was, now);
    expect([...changedOf(store.get()).tokens.keys()]).toEqual(['kept']);
    expect(otherChanges(store.get())).toEqual({ different: 1, oneSided: 0 });
  });

  it('names the tokens that are gone', () => {
    const { space, ...rest } = set('#750c0c');
    load({ ...rest, space }, rest);
    expect(changedOf(store.get()).gone).toEqual(['space.sm', 'space.md']);
  });

  it('reads a value the same however it is written', () => {
    expect(sameValue('4px', { value: 4, unit: 'px' })).toBe(true);
    expect(sameValue('600', 600)).toBe(true);
    expect(sameValue(['Inter', 'Arial'], 'Inter, Arial')).toBe(true);
    expect(sameValue({ color: '#ff0000', x: 1 }, { color: 'rgb(255, 0, 0)', x: 1 })).toBe(true);
    expect(sameValue({ color: '#ff0000' }, { color: '#ee0000' })).toBe(false);
    expect(sameValue('4px', '5px')).toBe(false);
    expect(sameValue({ x: 1 }, { x: 1, y: 2 })).toBe(false);
  });
});
