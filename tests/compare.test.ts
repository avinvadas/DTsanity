import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/model/defaults';
import type { Settings } from '../src/model/types';
import { loadFolder as load, minus, type LoadedFinding as Finding } from './oracle/loads';
import { meaningsOf } from './oracle/samples';
import { same, show } from './oracle/meaning';

/**
 * Compare two loads of a token set, finding by finding: what a round of
 * corrections fixed, what it broke and what it left. Runs only when asked:
 *
 *   npm run compare -- <before folder> <after folder>
 *
 * Everything stays on this machine. The report goes to the terminal and, with
 * COMPARE_OUT set, to that file as Markdown. COMPARE_SETTINGS takes the app's
 * settings as JSON (as it saves them), to count exactly as the app did.
 *
 * Besides findings, it lists every token whose resolved value changed in any
 * theme: corrections are meant to change the format, never the design.
 */

const BEFORE = process.env.COMPARE_BEFORE;
const AFTER = process.env.COMPARE_AFTER;

const countBy = <T,>(xs: T[], by: (x: T) => string) => {
  const m = new Map<string, number>();
  for (const x of xs) m.set(by(x), (m.get(by(x)) ?? 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1]);
};

describe.skipIf(!BEFORE || !AFTER)('compare two loads', () => {
  it(
    'reports what changed, finding by finding',
    () => {
      const out: string[] = [`# Findings: ${BEFORE} → ${AFTER}`, ''];
      const configs: [string, Settings][] = process.env.COMPARE_SETTINGS
        ? [['The app’s settings', { ...DEFAULT_SETTINGS, ...JSON.parse(process.env.COMPARE_SETTINGS) }]]
        : [
            ['Default settings', DEFAULT_SETTINGS],
            ['Legacy formats accepted', { ...DEFAULT_SETTINGS, acceptLegacy: true }],
          ];
      for (const [label, settings] of configs) {
        const a = load(resolve(BEFORE!), settings);
        const b = load(resolve(AFTER!), settings);
        const fixed = minus(a.all, b.all);
        const added = minus(b.all, a.all);
        const kept = minus(b.all, added);
        const counted = (xs: Finding[]) => xs.filter((x) => x.severity !== 'info').length;
        out.push(
          `## ${label}`,
          '',
          `Issues found (as the app counts them): ${a.total} → ${b.total}`,
          `All findings, info included: ${a.all.length} → ${b.all.length}`,
          `Fixed: ${fixed.length} (${counted(fixed)} counted) · New: ${added.length} (${counted(added)} counted) · Still there: ${kept.length}`,
          ...(b.unread.length ? ['', `Files that couldn't be read after: ${b.unread.join('; ')}`] : []),
          '',
          '### Fixed, by rule',
          ...countBy(fixed, (x) => `${x.rule} (${x.severity})`).map(([k, n]) => `- ${k}: ${n}`),
          '',
          '### New, by rule',
          ...countBy(added, (x) => `${x.rule} (${x.severity})`).map(([k, n]) => `- ${k}: ${n}`),
          '',
          '### New, by rule and file',
          ...countBy(added, (x) => `${x.rule} · ${x.file || '(set)'}`).map(([k, n]) => `- ${k}: ${n}`),
          '',
          '### New, examples (up to 5 per rule)',
        );
        const seen = new Map<string, number>();
        for (const x of added) {
          const n = seen.get(x.rule) ?? 0;
          if (n >= 5) continue;
          seen.set(x.rule, n + 1);
          out.push(`- [${x.rule}] ${x.file} › \`${x.place}\`: ${x.message}`);
        }
        // Tokens whose value means something else now, per theme; and tokens that came or went.
        const changed = new Map<string, string[]>();
        const gone = new Set<string>();
        const fresh = new Set<string>();
        for (const [theme, before] of a.values) {
          const after = b.values.get(theme);
          if (!after) continue;
          for (const [id, v] of before) {
            const w = after.get(id);
            if (!w) {
              gone.add(id);
              continue;
            }
            if (!v.ok || !w.ok) continue;
            const [m, n] = meaningsOf(v, w);
            if (!same(m, n)) changed.set(id, [...(changed.get(id) ?? []), `${theme}: ${show(m)} → ${show(n)}`]);
          }
          for (const id of after.keys()) if (!before.has(id)) fresh.add(id);
        }
        out.push(
          '',
          `### Values changed (${changed.size} tokens)`,
          ...[...changed].slice(0, 40).map(([id, ts]) => `- \`${id}\`: ${ts.slice(0, 2).join('; ')}${ts.length > 2 ? ` (+${ts.length - 2} themes)` : ''}`),
          ...(changed.size > 40 ? [`- … and ${changed.size - 40} more`] : []),
          '',
          `Tokens removed: ${gone.size}${gone.size ? ` (${[...gone].slice(0, 10).join(', ')}${gone.size > 10 ? ', …' : ''})` : ''}`,
          `Tokens added: ${fresh.size}${fresh.size ? ` (${[...fresh].slice(0, 10).join(', ')}${fresh.size > 10 ? ', …' : ''})` : ''}`,
          '',
        );
      }
      const text = out.join('\n');
      console.log(text);
      if (process.env.COMPARE_OUT) writeFileSync(process.env.COMPARE_OUT, text);
    },
    600_000,
  );
});
