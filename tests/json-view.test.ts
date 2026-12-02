import { describe, expect, it } from 'vitest';
import { changedLines, colorValues, prettyJson } from '../src/ui/json-view';

describe('prettyJson', () => {
  it('keeps short values on one line and stays the same JSON', () => {
    expect(prettyJson([0, 0, 0])).toBe('[0, 0, 0]');
    const v = [{ color: { colorSpace: 'srgb', components: [0, 0, 0], alpha: 0.16, hex: '#000000' }, blur: { value: 1, unit: 'px' }, inset: false }];
    expect(prettyJson(v)).toContain('    "blur": { "value": 1, "unit": "px" },');
    expect(JSON.parse(prettyJson(v))).toEqual(v);
    expect(JSON.parse(prettyJson({ a: [], b: {}, c: null }, 1))).toEqual({ a: [], b: {}, c: null });
  });
});

describe('changedLines', () => {
  it('marks only the lines that differ', () => {
    expect(changedLines('{\n  "a": 1,\n  "b": 2\n}', '{\n  "a": 1,\n  "b": 3\n}')).toEqual([false, false, true, false]);
    expect(changedLines('{\n  "a": 1\n}', '{\n  "a": 1,\n  "b": 3\n}')).toEqual([false, false, true, false]);
  });
});

describe('colorValues', () => {
  it('finds color objects and CSS colors, on the line each starts on', () => {
    const color = { colorSpace: 'srgb', components: [0, 0, 0], alpha: 0.16, hex: '#000000' };
    expect(colorValues(prettyJson([{ color, ref: '{base.black}' }, { color: 'rgba(0, 0, 0, 0.1)' }]))).toEqual([
      { line: 2, value: color },
      { line: 10, value: 'rgba(0, 0, 0, 0.1)' },
    ]);
    expect(colorValues('"#ff00aa"')).toEqual([{ line: 0, value: '#ff00aa' }]);
    expect(colorValues('{ "font": "Inter", "ref": "{a.b}" }')).toEqual([]);
  });
});
