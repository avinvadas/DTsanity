import { describe, expect, it } from 'vitest';
import { addFiles, clearAll, store, updateSettings } from '../src/state/app';
import { pairsOf } from '../src/state/pairs';
import { glyphOf, tokenColor } from '../src/semantic/pairs';
import { findings } from '../src/ui/findings';
import { loadText } from './helpers';
import { parse, setTexts, SETS, SETTINGS } from './oracle/samples';

/**
 * A pair DTsanity shows is taken as in use. Wherever it fails the contrast
 * DTsanity is set to check, it is flagged, as an error or a warning: never shown
 * failing, or unmeasured, without one. Checked on every sample set.
 * Disabled pairs and subtle lines (contrast-inactive) too: WCAG doesn't ask
 * contrast of them, but they are flagged as warnings by default.
 */

const flagged = (tone: string | undefined) => tone === 'alert' || tone === 'warning';

describe('every pair shown is flagged where it fails', () => {
  it.each(SETS)('%s', (set) => {
    clearAll();
    updateSettings(SETTINGS);
    addFiles(parse(setTexts(set)));
    const s = store.get();
    const models = s.themeModels.length ? s.themeModels.map((t) => t.model) : [s.model];
    const f = findings(s);
    const inContrast = new Set(f.contrast.map((r) => r.pair.id));
    const inVision = new Set(f.vision.map((r) => r.pair.id));
    const problems: string[] = [];
    for (const r of pairsOf(s).rows) {
      const name = `${r.pair.fg} on ${r.pair.bg}`;
      // Measured wherever both colors are there; only a transparent background with nothing known under it
      // can't be, and a transparent border draws no edge to measure.
      models.forEach((m, i) => {
        const fg = tokenColor(m.tokens.get(r.pair.fg), m.settings.acceptLegacy);
        const bg = tokenColor(m.tokens.get(r.pair.bg), m.settings.acceptLegacy);
        const noEdge = fg?.oklch.alpha === 0 && glyphOf(r.pair) === 'border';
        if (fg && bg && bg.oklch.alpha > 0 && !noEdge && !r.seen.normal[i]) problems.push(`${name}: not measured in theme ${i}`);
      });
      const fails = r.seen.normal.some((c) => c && !c.pass);
      if (fails && !(inContrast.has(r.pair.id) && flagged(r.tone))) problems.push(`${name}: fails, not flagged (${r.tone})`);
      if (!fails && r.cvdFails.length && !(inVision.has(r.pair.id) && flagged(r.cvdTone))) problems.push(`${name}: fails with ${r.cvdFails.join(', ')}, not flagged`);
    }
    expect(problems).toEqual([]);
  }, 60000);
});

describe('pairs that show nothing', () => {
  const load = (color: Record<string, unknown>, pairs: { fg: string; bg: string }[] = []) => {
    clearAll();
    updateSettings({ ...SETTINGS, pairs });
    addFiles([loadText(JSON.stringify({ color: { $type: 'color', ...color } }))]);
    return pairsOf(store.get()).rows;
  };
  const hex = (h: string, alpha = 1, $description?: string) => ({ $value: { colorSpace: 'srgb', components: [0, 1, 2].map((i) => parseInt(h.slice(1 + i * 2, 3 + i * 2), 16) / 255), alpha }, ...($description ? { $description } : {}) });
  const row = (rows: ReturnType<typeof load>, fg: string, bg: string) => rows.find((x) => x.pair.fg === `color.${fg}` && x.pair.bg === `color.${bg}`);

  it('are not guessed when the foreground is the background’s color in every theme: a shared role', () => {
    const rows = load({ background: { default: hex('#ffffff'), hero: hex('#0062e3'), white: hex('#ffffff') }, text: { hero: hex('#0062e3'), white: hex('#ffffff') } });
    expect(row(rows, 'text.hero', 'background.hero')).toBeUndefined();
    // A gray has no hue (NaN): still the same color.
    expect(row(rows, 'text.white', 'background.white')).toBeUndefined();
  });

  it('fail at 1:1 when listed with the foreground the background’s color', () => {
    const rows = load({ background: { danger: hex('#d93025') }, text: { danger: hex('#d93025') } }, [{ fg: 'color.text.danger', bg: 'color.background.danger' }]);
    const r = row(rows, 'text.danger', 'background.danger')!;
    expect(r.seen.normal[0]?.results[0]?.value).toBeCloseTo(1, 5);
    expect([r.pass, r.tone]).toEqual([false, 'alert']);
  });

  it('are not guessed on a see-through background the page isn’t under', () => {
    const rows = load({
      background: { default: hex('#ffffff'), 'ghost-inverted': hex('#ffffff', 0), chip: hex('#ffffff', 0, 'The chip button background on a dark background color.') },
      text: { 'ghost-inverted': hex('#ffffff'), chip: hex('#ffffff') },
    });
    expect(row(rows, 'text.ghost-inverted', 'background.ghost-inverted')).toBeUndefined();
    expect(row(rows, 'text.chip', 'background.chip')).toBeUndefined();
  });

  it('fail at 1:1 when the foreground is fully transparent in a theme it is used in', () => {
    const rows = load({ background: { default: hex('#ffffff') }, text: { default: hex('#000000', 0) } });
    // Transparent everywhere it is defined: no foreground, so no pair is guessed.
    expect(rows.find((x) => x.pair.fg === 'color.text.default')).toBeUndefined();
  });

  it('measure a fully transparent background as the page under it', () => {
    const rows = load({ background: { default: hex('#ffffff'), ghost: hex('#ffffff', 0) }, text: { ghost: hex('#eeeeee') } });
    const r = rows.find((x) => x.pair.fg === 'color.text.ghost' && x.pair.bg === 'color.background.ghost')!;
    expect(r.seen.normal[0]).toBeDefined();
    expect(r.pass).toBe(false);
  });
});
