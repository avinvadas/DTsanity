import { beforeEach, describe, expect, it } from 'vitest';
import { formatColor } from '../src/color/format';
import { addFiles, applyEdits, applyFixes, clearAll, reading, setPins, store, undo, updateSettings } from '../src/state/app';
import { baselineOf, changes, compare, hasChanges, originalState } from '../src/state/compare';
import { pairsOf } from '../src/state/pairs';
import { realias } from '../src/semantic/pairs';
import { loadText } from './helpers';
import { SETTINGS } from './oracle/samples';

const hex = (h: string) => ({ $value: { colorSpace: 'srgb', components: [0, 1, 2].map((i) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16) / 255) } });
const tokens = {
  color: {
    $type: 'color',
    gray: { 400: hex('#9ca3af'), 700: hex('#374151') },
    background: { default: hex('#ffffff') },
    text: { muted: { $value: '{color.gray.400}' } },
  },
};

describe('before and after', () => {
  beforeEach(() => {
    clearAll();
    updateSettings(SETTINGS);
    addFiles([loadText(JSON.stringify(tokens), 'tokens.json')]);
  });

  it('has nothing to compare until something changes', () => {
    expect(hasChanges(store.get())).toBe(false);
    expect(changes(compare(store.get()))).toEqual([]);
  });

  it('shows the files as loaded beside the files now', () => {
    const s = store.get();
    applyEdits('Re-alias', [realias(s.model, 'color.text.muted', 'color.gray.700')!]);
    const now = store.get();
    expect(hasChanges(now)).toBe(true);
    const c = compare(now);
    const hexOf = (side: 'before' | 'after') => formatColor(c[side].color('color.text.muted', 0)!, 'hex').text;
    expect([hexOf('before'), hexOf('after')]).toEqual(['#9ca3af', '#374151']);
    expect(changes(c).map((x) => x.id)).toEqual(['color.text.muted']);
    expect(c.pairs.map((p) => `${p.fg} on ${p.bg}`)).toEqual(['color.text.muted on color.background.default']);
    // The page's own pairs are still the files now: reading the original doesn't take their place.
    expect(pairsOf(now).rows[0]!.pass).toBe(true);
    undo();
    expect(hasChanges(store.get())).toBe(false);
  });
});

describe('files in an older format, fixed', () => {
  it('still show their original colors, though the checks leave that format out', () => {
    clearAll();
    updateSettings({ ...SETTINGS, acceptLegacy: false });
    // Colors as CSS strings: DTCG 2025.10 has color objects instead, and the fixes convert them.
    addFiles([loadText(JSON.stringify({ color: { $type: 'color', gray: { 400: { $value: '#9ca3af' } }, background: { default: { $value: '#ffffff' } }, text: { muted: { $value: '{color.gray.400}' } } } }), 'tokens.json')]);
    const fixes = store.get().model.issues.flatMap((i) => (i.fix ? [i.fix] : []));
    expect(applyFixes(fixes)).toBeGreaterThan(0);
    const s = store.get();
    const c = compare(s);
    expect(formatColor(c.before.color('color.text.muted', 0)!, 'hex').text).toBe('#9ca3af');
    expect(c.before.pairs.map((p) => p.id)).toEqual(c.after.pairs.map((p) => p.id));
    // Written otherwise, the same color: nothing changed to look at.
    expect(changes(c)).toEqual([]);
    expect(s.settings.acceptLegacy).toBe(false);
  });
});

describe('drawing a view from the original files', () => {
  beforeEach(() => {
    clearAll();
    updateSettings(SETTINGS);
    addFiles([loadText(JSON.stringify(tokens), 'tokens.json')]);
    applyEdits('Re-alias', [realias(store.get().model, 'color.text.muted', 'color.gray.700')!]);
  });

  const alias = () => store.get().model.tokens.get('color.text.muted')?.aliasOf;

  it('reads the original only while drawing, and leaves the live state alone', () => {
    expect(alias()).toBe('color.gray.700');
    expect(reading(originalState(store.get()), alias)).toBe('color.gray.400');
    expect(alias()).toBe('color.gray.700');
    expect(() => reading(originalState(store.get()), () => { throw new Error('drawing failed'); })).toThrow();
    expect(alias()).toBe('color.gray.700');
  });

  it('keeps choices made since: they are not changes to the files', () => {
    originalState(store.get());
    setPins('color.gray', ['400']);
    expect(originalState(store.get()).pins).toEqual({ 'color.gray': ['400'] });
  });

  it('compares with another version of the set, files and themes gone or new included', () => {
    const c = (h: string) => ({ $type: 'color', ...hex(h) });
    const theme = (to: string) => ({ text: { $type: 'color', $value: `{${to}}` } });
    const set = (files: Record<string, unknown>) => Object.entries(files).map(([name, t]) => ({ name, text: JSON.stringify(t) }));
    const before = set({ 'base.json': { gray: c('#777777') }, 'old.json': { teal: c('#008080') }, 'semantic.dark.json': theme('teal'), 'semantic.light.json': theme('gray') });
    const after = set({ 'base.json': { gray: c('#777777') }, 'new.json': { plum: c('#702060') }, 'semantic.dark.json': theme('plum'), 'semantic.light.json': theme('gray') });
    clearAll();
    addFiles(after.map((f) => loadText(f.text, f.name)));
    expect(hasChanges(store.get())).toBe(false);
    store.set({ baseline: baselineOf('a commit', before, store.get().settings) });
    expect(hasChanges(store.get())).toBe(true);
    const now = compare(store.get());
    const shown = changes(now).filter((x) => x.id === 'text');
    // Only the theme that changed, its color then read from a file that is gone.
    expect(shown.map((x) => now.themes[x.theme])).toEqual(['dark']);
    expect([formatColor(shown[0]!.before!, 'hex').text, formatColor(shown[0]!.after!, 'hex').text]).toEqual(['#008080', '#702060']);
    store.set({ baseline: baselineOf('a commit', after, store.get().settings) });
    expect(hasChanges(store.get())).toBe(false);
    clearAll();
    expect(store.get().baseline).toBeNull();
  });
});
