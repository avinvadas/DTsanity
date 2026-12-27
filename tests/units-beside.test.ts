import { beforeEach, describe, expect, it } from 'vitest';
import { parseJson, toJS } from '../src/json/cst';
import { dtcgToLegacy, legacyToDtcg } from '../src/legacy/convert';
import { withUnit } from '../src/legacy/values';
import { addFiles, applyFixes, clearAll, store } from '../src/state/app';
import { sameToken } from '../src/state/changed';
import { loadText } from './helpers';

/**
 * Some systems keep a size's unit in a property of its own (`"$value": 0.75, "$unit": "rem"`; HashiCorp's Helios
 * writes `unit`). A fix has to write the size in that unit: read as px, 0.75rem would come out 16 times smaller.
 */

const load = (tokens: unknown) => {
  clearAll();
  addFiles([loadText(JSON.stringify(tokens), 'tokens.json')]);
  return store.get().model;
};
const issue = (id: string) => store.get().model.issues.find((i) => i.target === id && i.category === 'values');
const fixAll = () => {
  applyFixes(store.get().model.issues.flatMap((i) => (i.fix ? [i.fix] : [])));
  return store.get().model;
};

beforeEach(() => clearAll());

describe('a unit written beside the value', () => {
  it.each([
    ['dimension', 0.75, '$unit', 'rem', { value: 0.75, unit: 'rem' }],
    ['dimension', '1.5', 'unit', 'rem', { value: 1.5, unit: 'rem' }],
    ['dimension', 1, '$unit', 'px', { value: 1, unit: 'px' }],
    ['dimension', -0.05, '$unit', 'rem', { value: -0.05, unit: 'rem' }],
    ['dimension', '2rem', '$unit', 'rem', { value: 2, unit: 'rem' }],
    ['dimension', '2rem', '$unit', null, { value: 2, unit: 'rem' }],
    ['dimension', 0, '$unit', 'rem', { value: 0, unit: 'rem' }],
    ['dimension', 0, '$unit', null, { value: 0, unit: 'px' }],
    ['dimension', 0, '$unit', 'em', { value: 0, unit: 'px' }],
    ['duration', 0.2, 'unit', 's', { value: 0.2, unit: 's' }],
  ])('%s %j with %s %j is fixed to %j', (type, value, key, unit, fixed) => {
    const was = load({ a: { $type: type, $value: value, [key]: unit } }).tokens.get('a')!;
    expect(issue('a')).toMatchObject({ code: 'legacy-value', fix: { label: 'Convert to the DTCG form' } });
    const now = fixAll().tokens.get('a')!;
    expect(now.rawValue).toEqual(fixed);
    expect(issue('a')).toBeUndefined();
    if (value !== 0) expect(sameToken(was, now)).toBe(true);
  });

  it.each([
    ['a unit DTCG has no place for', -0.05, 'em', 'invalid-value'],
    ['a number said to have no unit', 12, null, 'legacy-value'],
    ['a value in another unit', '16px', 'rem', 'legacy-value'],
  ])('offers no fix for %s', (_, value, unit, code) => {
    load({ a: { $type: 'dimension', $value: value, $unit: unit } });
    expect(issue('a')).toMatchObject({ code });
    expect(issue('a')!.fix).toBeUndefined();
    expect(fixAll().tokens.get('a')!.rawValue).toEqual(value);
  });

  it('still reads a number with no unit anywhere as px', () => {
    load({ a: { $type: 'dimension', $value: 12 } });
    expect(fixAll().tokens.get('a')!.rawValue).toEqual({ value: 12, unit: 'px' });
  });

  it('is read by the tokens that reference it, before and after the fix', () => {
    const set = {
      size: { $type: 'dimension', $value: 0.75, $unit: 'rem' },
      alias: { $type: 'dimension', $value: '{size}', $unit: null },
      text: { $type: 'typography', $value: { fontFamily: ['Inter', 'sans-serif'], fontSize: '{size}', fontWeight: 400, letterSpacing: '10%', lineHeight: 1.5 } },
    };
    const before = load(set);
    const [alias, text] = [before.tokens.get('alias')!, before.tokens.get('text')!];
    expect(alias.value).toBe('0.75rem');
    const after = fixAll();
    expect(after.tokens.get('alias')!.rawValue).toBe('{size}');
    expect(after.tokens.get('text')!.rawValue).toMatchObject({ fontSize: '{size}', letterSpacing: { value: 0.075, unit: 'rem' } });
    expect(sameToken(alias, after.tokens.get('alias')!)).toBe(true);
    expect(sameToken(text, after.tokens.get('text')!)).toBe(true);
  });

  it('leaves numbers and font weights alone', () => {
    const m = load({ n: { $type: 'number', $value: 1.5, $unit: null }, w: { $type: 'fontWeight', $value: 400, $unit: null } });
    expect([m.tokens.get('n')!.value, m.tokens.get('w')!.value]).toEqual([1.5, 400]);
    expect([issue('n'), issue('w')]).toEqual([undefined, undefined]);
  });
});

describe('in a legacy file', () => {
  it('reads the number in its unit, and writes it back the same way', () => {
    const file = { size: { sm: { value: 0.75, unit: 'rem', type: 'dimension' }, fast: { value: 0.2, unit: 's', type: 'duration' } } };
    const { doc } = legacyToDtcg(parseJson(JSON.stringify(file)).doc);
    const read = toJS(doc.root) as { size: Record<string, { $value: unknown }> };
    expect(read.size.sm!.$value).toEqual({ value: 0.75, unit: 'rem' });
    expect(read.size.fast!.$value).toEqual({ value: 0.2, unit: 's' });
    expect(toJS(dtcgToLegacy(doc, 'style-dictionary').doc.root)).toEqual(file);
  });
});

it('withUnit keeps references and words', () => {
  expect([withUnit('{size.sm}', 'rem'), withUnit('auto', 'px'), withUnit(4, undefined)]).toEqual(['{size.sm}', 'auto', 4]);
});
