import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { serialize } from 'colorjs.io/fn';
import { converter, differenceEuclidean, parse, toGamut, wcagContrast, type Rgb } from 'culori';
// @ts-expect-error apca-w3 ships no types
import { APCAcontrast, sRGBtoY } from 'apca-w3';
import { describe, it } from 'vitest';
import type { ColorInfo } from '../src/color/format';
import type { Vision } from '../src/color/cvd';
import { DEFAULT_SETTINGS } from '../src/model/defaults';
import { pairsOf } from '../src/state/pairs';
import { loadFolder } from './oracle/loads';

/**
 * Cross-check of the color math: every pair DTsanity checks, in every theme
 * and vision type, measured again by code we didn't write (npm run
 * crosscheck:color). From each color as written, culori maps it into sRGB
 * (CSS Color 4), blends translucent colors and measures WCAG contrast;
 * apca-w3, APCA's reference code, measures APCA. Sibling groups (status
 * colors) are measured the same way.
 *
 * Color blindness is simulated by DaltonLens (when .crosscheck/venv exists,
 * see docs/development.md): its Machado 2009, the model DTsanity uses, checks
 * our implementation; its Brettel 1997, the usual reference for dichromacy,
 * checks the choice of model. culori's own filters aren't used: they apply
 * Machado's matrices to gamma-encoded values, where the model is defined on
 * linear RGB.
 *
 * Only DTsanity's detection of pairs and themes is shared; every number is
 * computed again. Writes corpus/crosscheck-color.md and .json.
 */

const RUN = process.env.CROSSCHECK;
const ROOT = resolve(__dirname, '..');
const SETS = (process.env.CROSSCHECK_SETS ?? '').split(',').filter(Boolean);
const PY = join(ROOT, '.crosscheck', 'venv', 'bin', 'python');
// Legacy formats accepted, so sets that write colors as CSS strings are measured too.
const SETTINGS = { ...DEFAULT_SETTINGS, acceptLegacy: true, contrast: ['wcag', 'apca'] as ('wcag' | 'apca')[] };
const SAMPLE = 8;

type C = Rgb;
const toRgb = toGamut('rgb', 'oklch');
const rgbOf = (info: ColorInfo): C => {
  const c = toRgb(parse(serialize(info.source as never))!) as C;
  return { ...c, alpha: c.alpha ?? 1 };
};
const unmapped = (info: ColorInfo) => parse(serialize(info.source as never))!;
const blend = (f: C, b: C): C => {
  const a = f.alpha ?? 1;
  if (a >= 1) return f;
  return { mode: 'rgb', r: a * f.r + (1 - a) * b.r, g: a * f.g + (1 - a) * b.g, b: a * f.b + (1 - a) * b.b, alpha: 1 };
};
const lrgb = converter('lrgb');
const rgb = converter('rgb');
const DICHROMACY = new Set<Vision>(['protan', 'deutan', 'tritan']);
/** Typical vision, or no color at all (relative luminance); the three dichromacies go to DaltonLens. */
function simulate(c: C, v: Vision): C {
  if (v !== 'achroma') return c;
  const l = lrgb(c);
  const y = 0.2126 * l.r + 0.7152 * l.g + 0.0722 * l.b;
  return { ...rgb({ mode: 'lrgb', r: y, g: y, b: y }), alpha: c.alpha };
}
const to255 = (c: C) => [c.r * 255, c.g * 255, c.b * 255];
const byte = (c: C) => to255(c).map((x) => Math.max(0, Math.min(255, Math.round(x)))) as [number, number, number];
const fromByte = ([r, g, b]: number[], alpha = 1): C => ({ mode: 'rgb', r: r! / 255, g: g! / 255, b: b! / 255, alpha });
const measure = (fg: C, bg: C) => {
  const shown = blend(fg, bg);
  return { wcag: wcagContrast(shown, bg), apca: Math.abs(APCAcontrast(sRGBtoY(to255(shown)), sRGBtoY(to255(bg))) as number) };
};
const oklabDistance = differenceEuclidean('oklab');
/** A verdict that differs only because both values sit on the threshold: DaltonLens rounds colors to 8 bits. */
const atEdge = (f: { ours: string; theirs: string }) => {
  const o = parseFloat(f.ours);
  const t = parseFloat(f.theirs);
  const at = parseFloat(f.theirs.split(' at ')[1] ?? 'NaN');
  const tol = at > 20 ? 1.5 : at < 1 ? 0.01 : 0.1;
  return Math.abs(o - at) <= tol && Math.abs(t - at) <= tol;
};

function listSets(): string[] {
  const d = join(ROOT, 'samples');
  return readdirSync(d)
    .filter((n) => statSync(join(d, n)).isDirectory())
    .sort();
}

interface Flip {
  set: string;
  theme: string;
  vision: string;
  what: string;
  ours: string;
  theirs: string;
}

describe.skipIf(!RUN)('cross-check of the color math', () => {
  it(
    'measures every checked pair and group again with other code',
    () => {
      const sets = SETS.length ? SETS : listSets();
      const stats = { pairs: 0, checks: 0, wcagMax: 0, apcaMax: 0, groups: 0, groupChecks: 0, distMax: 0 };
      const flips: Flip[] = [];
      const near: Flip[] = [];
      // DaltonLens: colors to simulate, and what to do with them once simulated.
      const queue: number[][] = [];
      const index = new Map<string, number>();
      const ask = (c: C) => {
        const b = byte(c);
        const k = b.join(',');
        if (!index.has(k)) index.set(k, queue.push(b) - 1);
        return index.get(k)!;
      };
      const later: ((sim: Record<'brettel' | 'machado', Record<string, number[][]>>) => void)[] = [];
      const model = { brettel: { checks: 0, flips: [] as Flip[] }, machado: { checks: 0, flips: [] as Flip[], max: { wcag: 0, apca: 0 } } };
      const perSet: Record<string, unknown> = {};
      // Findings, not checks: a pair that passes with typical vision is a color-blindness finding when it fails in some
      // theme with a deficiency; a group is one when its closest members are too close. By model, per deficiency.
      const found = { ours: new Map<string, boolean>(), brettel: new Map<string, boolean>() };
      const mark = (m: Map<string, boolean>, k: string, fail: boolean) => m.set(k, (m.get(k) ?? false) || fail);

      for (const set of sets) {
        const s = loadFolder(join(ROOT, 'samples', set), SETTINGS).s;
        const themes = s.themeModels.length ? s.themeModels.map((m) => m.theme.name) : ['(no themes)'];
        const p = pairsOf(s);
        const before = { ...stats, flips: flips.length };
        for (const row of p.rows) {
          stats.pairs++;
          const normalPasses = row.seen.normal.every((c) => !c || c.pass);
          themes.forEach((theme, i) => {
            const normal = row.seen.normal[i];
            if (!normal) return;
            // The colors as written: the foreground, the background, and what a translucent background sits on.
            const fg = rgbOf(normal.fg);
            const rawBg = rgbOf(normal.under?.bg ?? normal.bg);
            const bg = normal.under ? blend(rawBg, rgbOf(normal.under.page)) : rawBg;
            const what = `\`${row.pair.fg}\` on \`${row.pair.bg}\``;
            for (const v of ['normal', 'protan', 'deutan', 'tritan', 'achroma'] as Vision[]) {
              const check = row.seen[v][i];
              if (!check) continue;
              stats.checks++;
              if (DICHROMACY.has(v)) {
                // DaltonLens works on 8-bit colors; the alpha of a translucent foreground is kept apart.
                const fi = ask(fg);
                const bi = ask(bg);
                const key = `${set} · ${v} · \`${row.pair.fg}\` on \`${row.pair.bg}\``;
                if (normalPasses) mark(found.ours, key, !check.pass);
                later.push((sim) => {
                  for (const name of ['brettel', 'machado'] as const) {
                    const mm = measure(fromByte(sim[name][v]![fi]!, fg.alpha), fromByte(sim[name][v]![bi]!));
                    model[name].checks++;
                    if (name === 'brettel' && normalPasses) mark(found.brettel, key, !check.results.every((r) => mm[r.level.metric] >= r.level.threshold));
                    for (const r of check.results) {
                      const pass = mm[r.level.metric] >= r.level.threshold;
                      if (pass !== r.pass) model[name].flips.push({ set, theme, vision: v, what, ours: `${r.value.toFixed(2)} (${r.pass ? 'pass' : 'fail'})`, theirs: `${mm[r.level.metric].toFixed(2)} (${pass ? 'pass' : 'fail'}) at ${r.level.threshold}` });
                      else if (name === 'machado') model.machado.max[r.level.metric] = Math.max(model.machado.max[r.level.metric], Math.abs(mm[r.level.metric] - r.value));
                    }
                  }
                });
                continue;
              }
              const m = measure(simulate(fg, v), simulate(bg, v));
              if (check.values.wcag !== undefined) stats.wcagMax = Math.max(stats.wcagMax, Math.abs(m.wcag - check.values.wcag));
              if (check.values.apca !== undefined) stats.apcaMax = Math.max(stats.apcaMax, Math.abs(m.apca - check.values.apca));
              for (const r of check.results) {
                const theirs = m[r.level.metric];
                const pass = theirs >= r.level.threshold;
                const f = { set, theme, vision: v, what, ours: `${r.value.toFixed(2)} (${r.pass ? 'pass' : 'fail'})`, theirs: `${theirs.toFixed(2)} (${pass ? 'pass' : 'fail'}) at ${r.level.threshold}` };
                if (pass !== r.pass) flips.push(f);
                else if (Math.abs(theirs - r.value) > (r.level.metric === 'wcag' ? 0.05 : 1)) near.push(f);
              }
            }
          });
        }
        for (const g of p.siblings) {
          stats.groups++;
          g.checks.forEach((c, i) => {
            if (!c) return;
            for (const r of c.results) {
              stats.groupChecks++;
              const cs = c.colors.map((x) => ({ id: x.id, info: x.info }));
              const f0 = { set, theme: themes[i]!, vision: r.vision, what: `group \`${g.group.id}\` (closest: ${r.closest.join(', ')})`, ours: `${r.distance.toFixed(3)} (${r.pass ? 'pass' : 'fail'})` };
              if (DICHROMACY.has(r.vision)) {
                const ids = cs.map((x) => ask(rgbOf(x.info)));
                const v = r.vision;
                const key = `${set} · ${v} · group \`${g.group.id}\``;
                mark(found.ours, key, !r.pass);
                later.push((sim) => {
                  for (const name of ['brettel', 'machado'] as const) {
                    let d = Infinity;
                    for (let a = 0; a < ids.length; a++) for (let b = a + 1; b < ids.length; b++) d = Math.min(d, oklabDistance(fromByte(sim[name][v]![ids[a]!]!), fromByte(sim[name][v]![ids[b]!]!)));
                    model[name].checks++;
                    if (name === 'brettel') mark(found.brettel, key, d < SETTINGS.cvdDistance);
                    if (d >= SETTINGS.cvdDistance !== r.pass) model[name].flips.push({ ...f0, theirs: `${d.toFixed(3)} (${d >= SETTINGS.cvdDistance ? 'pass' : 'fail'}) at ${SETTINGS.cvdDistance}` });
                  }
                });
                continue;
              }
              let best = Infinity;
              for (let a = 0; a < cs.length; a++)
                for (let b = a + 1; b < cs.length; b++) {
                  const d = r.vision === 'normal' ? oklabDistance(unmapped(cs[a]!.info), unmapped(cs[b]!.info)) : oklabDistance(simulate(rgbOf(cs[a]!.info), r.vision), simulate(rgbOf(cs[b]!.info), r.vision));
                  best = Math.min(best, d);
                }
              stats.distMax = Math.max(stats.distMax, Math.abs(best - r.distance));
              const pass = best >= SETTINGS.cvdDistance;
              const f = { ...f0, theirs: `${best.toFixed(3)} (${pass ? 'pass' : 'fail'}) at ${SETTINGS.cvdDistance}` };
              if (pass !== r.pass) flips.push(f);
            }
          });
        }
        perSet[set] = { pairs: stats.pairs - before.pairs, checks: stats.checks - before.checks, groups: stats.groups - before.groups, flips: flips.length - before.flips };
      }

      const daltonlens = existsSync(PY);
      if (daltonlens) {
        const out = execFileSync(PY, [join(ROOT, 'scripts', 'crosscheck-daltonlens.py')], { input: JSON.stringify({ colors: queue }), maxBuffer: 1 << 28 }).toString();
        const sim = JSON.parse(out);
        for (const f of later) f(sim);
      }

      const lost = [...found.ours].filter(([k, f]) => f && found.brettel.get(k) === false).map(([k]) => k);
      const gained = [...found.brettel].filter(([k, f]) => f && found.ours.get(k) === false).map(([k]) => k);
      const byKey = (ks: string[]) => ['protan', 'deutan', 'tritan'].map((v) => `${v} ${ks.filter((k) => k.includes(` · ${v} · `)).length}`).join(', ');
      const list = (xs: Flip[]) => xs.slice(0, SAMPLE).map((f) => `- ${f.set} · ${f.theme} · ${f.vision} · ${f.what}: DTsanity ${f.ours}, other ${f.theirs}`);
      const byVision = (xs: Flip[]) => [...new Set(xs.map((f) => f.vision))].map((v) => `${v} ${xs.filter((f) => f.vision === v).length}`).join(', ') || 'none';
      const md = [
        '# Cross-check: the color math',
        '',
        'Generated by `npm run crosscheck:color`. Every pair and sibling group DTsanity checks (WCAG and APCA on, legacy formats accepted),',
        'in every theme and vision type, measured again from the colors as written by code we didn’t write:',
        '[culori](https://culorijs.org) for gamut mapping, blending and WCAG, [apca-w3](https://github.com/Myndex/apca-w3),',
        'APCA’s reference code, and [DaltonLens](https://daltonlens.org) for color blindness. Only the choice of pairs and themes is shared.',
        '',
        'Typical vision and achromatopsia are measured here; protanopia, deuteranopia and tritanopia in the DaltonLens section.',
        '',
        `**${stats.checks} pair checks** (${stats.pairs} pairs) and **${stats.groupChecks} group checks** (${stats.groups} groups) in ${sets.length} sets.`,
        '',
        `- Largest difference: WCAG ${stats.wcagMax.toFixed(4)}, APCA Lc ${stats.apcaMax.toFixed(3)}, group distance ${stats.distMax.toFixed(4)}.`,
        `- Pass or fail differs: **${flips.length}** (${byVision(flips)}).`,
        `- Same verdict, but a value differs by more than 0.05 (WCAG) or Lc 1 (APCA): ${near.length}.`,
        '',
        ...(flips.length ? ['## Where the verdict differs', '', ...list(flips), ''] : []),
        ...(near.length ? ['## Values that differ', '', ...list(near), ''] : []),
        '## The simulation model: DaltonLens',
        '',
        ...(daltonlens
          ? [
              'The same checks for protanopia, deuteranopia and tritanopia, simulated by DaltonLens on 8-bit colors.',
              'Machado is the model DTsanity uses, so differences there are rounding or a bug; Brettel 1997 is another',
              'model, so differences there are where the choice of model changes a finding.',
              '',
              `- Machado (DaltonLens): ${model.machado.checks} checks, verdict differs in ${model.machado.flips.length} (${byVision(model.machado.flips)}), ${model.machado.flips.filter(atEdge).length} of them on the threshold, within 8-bit rounding (WCAG 0.1, Lc 1.5); largest difference where it agrees: WCAG ${model.machado.max.wcag.toFixed(3)}, APCA Lc ${model.machado.max.apca.toFixed(2)}.`,
              `- Brettel 1997: ${model.brettel.checks} checks, verdict differs in ${model.brettel.flips.length} (${byVision(model.brettel.flips)}).`,
              '',
              `In findings: DTsanity (Machado) reports ${[...found.ours.values()].filter(Boolean).length} color-blindness findings by deficiency (a pair or group under one deficiency).`,
              `With Brettel 1997, ${lost.length} of them wouldn’t be reported (${byKey(lost)}) and ${gained.length} others would (${byKey(gained)}).`,
              '',
              ...(lost.length ? ['Reported with Machado only:', '', ...lost.slice(0, SAMPLE).map((k) => `- ${k}`), ''] : []),
              ...(gained.length ? ['Reported with Brettel only:', '', ...gained.slice(0, SAMPLE).map((k) => `- ${k}`), ''] : []),
              ...(model.machado.flips.length ? ['### Machado, DaltonLens', '', ...list(model.machado.flips), ''] : []),
              ...(model.brettel.flips.length ? ['### Brettel 1997', '', ...list(model.brettel.flips), ''] : []),
            ]
          : ['Not run: set up .crosscheck/venv as docs/development.md describes.', '']),
        '## By set',
        '',
        '| Set | Pairs | Pair checks | Groups | Verdicts that differ |',
        '|---|---|---|---|---|',
        ...Object.entries(perSet).map(([k, v]) => {
          const x = v as { pairs: number; checks: number; groups: number; flips: number };
          return `| ${k} | ${x.pairs} | ${x.checks} | ${x.groups} | ${x.flips} |`;
        }),
        '',
      ];
      writeFileSync(join(ROOT, 'corpus', 'crosscheck-color.md'), md.join('\n'));
      writeFileSync(
        join(ROOT, 'corpus', 'crosscheck-color.json'),
        JSON.stringify({ stats, flips, near: near.length, findings: daltonlens ? { ours: [...found.ours.values()].filter(Boolean).length, machadoOnly: lost, brettelOnly: gained } : null, daltonlens: daltonlens ? { machado: { checks: model.machado.checks, flips: model.machado.flips, max: model.machado.max }, brettel: { checks: model.brettel.checks, flips: model.brettel.flips.length, byVision: byVision(model.brettel.flips) } } : null, perSet }, null, 1),
      );
      console.log(md.slice(0, 40).join('\n'));
    },
    60 * 60_000,
  );
});
