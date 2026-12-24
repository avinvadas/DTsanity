import { beforeEach, describe, expect, it } from 'vitest';
import { formatColor } from '../src/color/format';
import { fixPrompt } from '../src/io/prompt';
import { loadText } from './helpers';
import { convertLegacyValue } from '../src/legacy/values';
import { holdsReference } from '../src/model/build';
import { DEFAULT_SETTINGS } from '../src/model/defaults';
import { addFiles, clearAll, store, updateSettings } from '../src/state/app';
import { baselineOf, changeCounts, changes, colorsBroken, compare, unreadBefore } from '../src/state/compare';
// @ts-expect-error plain script
import { keyOf } from '../scripts/corpus-key.mjs';

const hex = (h: string) => ({ colorSpace: 'srgb', components: [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) });
const file = (tokens: Record<string, unknown>) => JSON.stringify({ color: { $type: 'color', ...tokens } });
const pair = (fg: string, bg: string) => file({ text: { danger: { $value: hex(fg) } }, bg: { danger: { $value: hex(bg) } } });
const lineOf = (rule: string) => fixPrompt(store.get()).entries.find((e) => e.rule === rule)?.line ?? '';

beforeEach(() => {
  clearAll();
  updateSettings({ ...DEFAULT_SETTINGS });
});

describe('what a round of fixes needs to know', () => {
  it('a pair failing its contrast says the lowest it falls to with a deficiency', () => {
    addFiles([loadText(pair('#e70866', '#e0e4e9'), 't.tokens.json')]);
    expect(lineOf('contrast-text')).toMatch(/has 3\.56, #e70866 on #e0e4e9\. Simulated: down to 2\.92 with Deuteranopia \(green-blind\)\./);
  });

  it('says nothing where the simulated contrast is nearly the same', () => {
    addFiles([loadText(pair('#8f90a0', '#ffffff'), 't.tokens.json')]);
    expect(lineOf('contrast-text')).toMatch(/has 3\.15/);
    expect(lineOf('contrast-text')).not.toMatch(/Simulated/);
  });

  it('a pair failing only with a deficiency gives the contrast there, and keeps its lasting name', () => {
    addFiles([loadText(pair('#ff649c', '#243346'), 't.tokens.json')]);
    const line = lineOf('cvd-pair');
    expect(line).toMatch(/Simulated: 3\.54 with Protanopia \(red-blind\), 4\.13 with Tritanopia \(blue-blind\)\./);
    expect(keyOf('cvd-pair', line)).toBe(keyOf('cvd-pair', line.replace(/ Simulated:.*?\.(?= References|$)/, '')));
  });

  it('counts apart the colors that look different and those in one version only', () => {
    addFiles([loadText(file({ a: { $value: hex('#111111') }, b: { $value: hex('#222222') }, c: { $value: hex('#333333') } }), 't.tokens.json')]);
    store.set({ baseline: baselineOf('before', [{ name: 't.tokens.json', text: file({ a: { $value: hex('#aaaaaa') }, b: { $value: hex('#222222') } }) }], store.get().settings) });
    expect(changeCounts(changes(compare(store.get())))).toEqual({ different: 1, oneSided: 1 });
  });

  it('names every color a change altered or lost, but not one that was renamed or could not be read', () => {
    const now = file({ red: { $value: hex('#0263e0') }, kept: { $value: hex('#222222') }, renamed: { $value: hex('#abcdef') }, read: { $value: hex('#444444') } });
    const was = file({ red: { $value: hex('#750c0c') }, kept: { $value: '#222222' }, 'old name': { $value: hex('#abcdef') }, lost: { $value: hex('#333333') }, read: { $value: 'not a color' } });
    addFiles([loadText(now, 't.tokens.json')]);
    store.set({ baseline: baselineOf('before', [{ name: 't.tokens.json', text: was }], store.get().settings) });
    const c = compare(store.get());
    expect(colorsBroken(c).map((x) => [x.id, !!x.after]).sort()).toEqual([['color.lost', false], ['color.red', true]]);
    expect(unreadBefore(c)).toBe(1);
  });

  it('looks at the colors within shadows, gradients and borders, however each is written', () => {
    const set = (tokens: Record<string, unknown>) => JSON.stringify(tokens);
    const px = (value: number) => ({ value, unit: 'px' });
    const shadow = (h: string) => ({ $type: 'shadow', $value: { offsetX: px(0), offsetY: px(1), blur: px(2), spread: px(0), color: hex(h) } });
    const stops = (...h: string[]) => ({ $type: 'gradient', $value: h.map((x, i) => ({ color: hex(x), position: i })) });
    const was = set({ kept: { $value: '0 1px 2px 0 #750c0c' }, turned: shadow('#750c0c'), fade: stops('#111111', '#222222'), line: { $value: '1px solid black' }, 'old name': shadow('#abcdef'), font: { $type: 'fontFamily', $value: 'Tan' } });
    const now = set({ kept: shadow('#750c0c'), turned: shadow('#0263e0'), fade: stops('#111111', '#333333'), line: { $value: '1px solid red' }, renamed: shadow('#abcdef'), font: { $type: 'fontFamily', $value: ['Tan'] } });
    addFiles([loadText(now, 't.tokens.json')]);
    store.set({ baseline: baselineOf('before', [{ name: 't.tokens.json', text: was }], store.get().settings) });
    expect(colorsBroken(compare(store.get())).map((x) => [x.id, x.within, formatColor(x.before, 'hex').text, x.after && formatColor(x.after, 'hex').text])).toEqual([
      ['turned', true, '#750c0c', '#0263e0'],
      ['fade', true, '#222222', '#333333'],
      ['line', true, '#000000', '#ff0000'],
    ]);
  });

  it('reads braces around code as code, not as a reference', () => {
    const code = '@function gap() { @return 1rem; }';
    expect(holdsReference(code)).toBe(false);
    expect(holdsReference('calc({size.unit} * 2)')).toBe(true);
    expect(holdsReference('@function gap() { @return {size.unit}; }')).toBe(true);
    const notes: string[] = [];
    expect(convertLegacyValue('function', code, (m) => notes.push(m))).toBe(code);
    convertLegacyValue('dimension', 'calc({size.unit} * 2)', (m) => notes.push(m));
    expect(notes).toHaveLength(1);
  });
});
