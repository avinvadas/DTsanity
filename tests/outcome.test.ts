import { beforeEach, describe, expect, it } from 'vitest';
import { parseSource } from '../src/io/load';
import { DEFAULT_SETTINGS } from '../src/model/defaults';
import type { SourceFile } from '../src/model/types';
import { addFiles, clearAll, store } from '../src/state/app';
import { baselineOf } from '../src/state/compare';
import { causesOf, countsText, outcomeOf } from '../src/state/outcome';

/** What a change did to the findings: solved, still open, new or worse, and which changed token did it. */

const color = (hex: string) => ({ $value: { colorSpace: 'srgb', components: [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255), hex } });
const set = (label: string, link: string, extra: object = {}) =>
  JSON.stringify({ $type: 'color', base: { ink: color(label), blue: color(link), white: color('#ffffff') }, button: { text: { $value: '{base.ink}' }, background: { $value: '{base.white}' } }, link: { text: { $value: '{base.blue}' }, background: { $value: '{base.white}' } }, ...extra });
function change(before: string, after: string) {
  store.set({ baseline: baselineOf('the original', [{ name: 'tokens.json', text: before }], DEFAULT_SETTINGS) });
  addFiles([parseSource({ name: 'tokens.json', text: after, origin: 'file' }, DEFAULT_SETTINGS) as SourceFile]);
  return outcomeOf(store.get());
}
const names = (list: readonly { title: string; tokens: string[] }[]) => list.map((f) => `${f.title}: ${f.tokens[0]}`);

describe('the outcome of a change', () => {
  beforeEach(() => clearAll());

  it('tells what it solved from what it brought', () => {
    const o = change(set('#222222', '#bbbbbb'), set('#bbbbbb', '#0044cc'));
    expect(names(o.solved)).toEqual(['Low text contrast: link.text']);
    expect(names(o.fresh)).toEqual(['Low text contrast: button.text']);
    expect(o.fresh[0]!.worse).toBe(false);
    expect(countsText(o)).toBe('1 solved · 1 new · 0 still open');
  });

  it('counts one that got worse apart, and leaves one that got better, or stayed, open', () => {
    const o = change(set('#999999', '#bbbbbb'), set('#cccccc', '#999999'));
    expect(o.fresh.map((f) => [f.tokens[0], f.worse])).toEqual([['button.text', true]]);
    expect(o.fresh[0]!.at[0]!.was).toMatch(/^2\.\d+, needs 4\.5/);
    expect(names(o.open)).toEqual(['Low text contrast: link.text']);
  });

  it('names the token that was changed as the cause, not the one that follows it', () => {
    change(set('#222222', '#0044cc'), set('#bbbbbb', '#0044cc'));
    expect([...causesOf(store.get()).keys()]).toEqual(['base.ink']);
  });

  it('sees findings about the files too', () => {
    const o = change(set('#222222', '#0044cc'), set('#222222', '#0044cc', { extra: { $value: '{base.gone}' } }));
    expect(o.fresh.map((f) => f.rule)).toContain('unresolved-reference');
  });

  it('is empty when nothing changed', () => {
    const o = change(set('#bbbbbb', '#0044cc'), set('#bbbbbb', '#0044cc'));
    expect([o.solved.length, o.fresh.length]).toEqual([0, 0]);
  });
});
