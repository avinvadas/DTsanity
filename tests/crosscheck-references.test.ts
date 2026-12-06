import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import StyleDictionary from 'style-dictionary';
import { describe, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/model/defaults';
import { loadFolder } from './oracle/loads';

/**
 * Cross-check of references, theme by theme (npm run crosscheck:references).
 * For every theme DTsanity finds in a sample set, Style Dictionary, the most
 * used token build tool, reads that theme's files in the same order and
 * resolves every reference. Its broken and circular references are matched
 * with DTsanity's, token by token. A difference points at reference
 * resolution, or at the files DTsanity put in the theme.
 *
 * Style Dictionary also reports tokens defined twice in a theme's files
 * (collisions): listed, as a sign of how DTsanity grouped the files.
 *
 * Themes Style Dictionary can't express are left out and counted: Tokens
 * Studio themes made of sets inside one file. Writes
 * corpus/crosscheck-references.md and .json.
 */

const RUN = process.env.CROSSCHECK;
const ROOT = resolve(__dirname, '..');
const SETS = (process.env.CROSSCHECK_SETS ?? '').split(',').filter(Boolean);
// Legacy formats accepted: Style Dictionary reads its own format, so those sets are compared too.
const SETTINGS = { ...DEFAULT_SETTINGS, acceptLegacy: true };
const SAMPLE = 8;
const BROKEN = new Set(['unresolved-reference', 'reference-to-group']);
const CIRCULAR = new Set(['circular-reference']);

function listSets(): string[] {
  const d = join(ROOT, 'samples');
  return readdirSync(d)
    .filter((n) => statSync(join(d, n)).isDirectory())
    .sort();
}

/** Style Dictionary on these files, in this order: what it says about references and collisions. */
async function styleDictionary(files: string[]): Promise<{ broken: Set<string>; circular: Set<string>; collisions: string[]; failed?: string }> {
  const lines: string[] = [];
  const orig = { log: console.log, warn: console.warn, error: console.error, info: console.info };
  console.log = console.warn = console.error = console.info = (...a: unknown[]) => lines.push(...a.join(' ').split('\n'));
  let failed: string | undefined;
  try {
    const usesDtcg = files.some((f) => readFileSync(f, 'utf8').includes('"$value"') || readFileSync(f, 'utf8').includes('$value:'));
    const sd = new StyleDictionary({
      source: files,
      usesDtcg,
      log: { verbosity: 'verbose', warnings: 'warn', errors: { brokenReferences: 'console' } },
      platforms: { check: { transforms: ['name/kebab'] } },
    });
    await sd.hasInitialized;
    await sd.getPlatformTokens('check');
  } catch (e) {
    failed = (e as Error).message.split('\n').find(Boolean)?.slice(0, 200);
  } finally {
    Object.assign(console, orig);
  }
  const broken = new Set<string>();
  const circular = new Set<string>();
  const collisions: string[] = [];
  for (const l of lines) {
    let m = /^\{(.+?)\} tries to reference \{(.+?)\}, which is not defined/.exec(l.trim());
    if (m) broken.add(m[1]!);
    m = /^Circular definition cycle for \{(.+?)\}/.exec(l.trim());
    if (m) circular.add(m[1]!);
    m = /^Collision detected at: (.+?)! /.exec(l.trim());
    if (m && !m[1]!.includes('$')) collisions.push(m[1]!);
  }
  return { broken, circular, collisions, failed };
}

describe.skipIf(!RUN)('cross-check of references', () => {
  it(
    'resolves every theme again with Style Dictionary',
    async () => {
      const sets = SETS.length ? SETS : listSets();
      const rows: string[] = [];
      const onlySd: string[] = [];
      const onlyDt: string[] = [];
      const collided: string[] = [];
      const failed: string[] = [];
      const total = { themes: 0, compared: 0, modes: 0, skipped: 0, agreed: 0, chained: 0, onlySd: 0, onlyDt: 0, collisions: 0 };
      const skippedWhy = new Map<string, number>();
      const json: Record<string, unknown> = {};
      for (const set of sets) {
        const dir = join(ROOT, 'samples', set);
        const s = loadFolder(dir, SETTINGS).s;
        const name = new Map(s.files.map((f) => [f.id, f.name]));
        const themes = s.themeModels.length
          ? s.themeModels.map((m) => ({ name: m.theme.name, source: m.theme.source, scope: m.theme.scope, fileIds: m.theme.fileIds, model: m.model }))
          : [{ name: '(no themes)', source: 'none', scope: {}, fileIds: s.files.map((f) => f.id), model: s.model }];
        const row = { themes: themes.length, compared: 0, modes: 0, skipped: 0, agreed: 0, chained: 0, onlySd: 0, onlyDt: 0, collisions: 0 };
        for (const t of themes) {
          const files = t.fileIds.map((id) => name.get(id)).filter((n): n is string => !!n && !/(^|\/)\$(themes|metadata)\.json$/.test(n));
          // What Style Dictionary can't read: a Tokens Studio theme made of sets inside a file, and Theo files, whose
          // references point into an "aliases" block of their own.
          const why =
            t.source === 'tokens-studio' || (t.scope as { sets?: unknown }).sets
              ? 'Tokens Studio sets'
              : files.some((f) => /^\s*\{\s*"aliases"\s*:/.test(readFileSync(join(dir, f), 'utf8')) || /"props"\s*:\s*[{[]/.test(readFileSync(join(dir, f), 'utf8')))
                ? 'Theo format'
                : files.some((f) => /"sets"\s*:\s*\{\s*"[^"]+"\s*:\s*\{\s*"(\$schema|value)"/.test(readFileSync(join(dir, f), 'utf8')))
                  ? 'Spectrum sets'
                  : undefined;
          if (why) {
            row.skipped++;
            skippedWhy.set(why, (skippedWhy.get(why) ?? 0) + 1);
            continue;
          }
          row.compared++;
          // A theme read from the modes inside tokens: Style Dictionary reads only $value.
          if ((t.scope as { mode?: string }).mode) row.modes++;
          const sd = await styleDictionary(files.map((f) => join(dir, f)));
          if (sd.failed) failed.push(`${set} · ${t.name}: ${sd.failed}`);
          const dtBroken = new Set(t.model.issues.filter((i) => BROKEN.has(i.code) && i.target).map((i) => i.target!));
          const dtCircular = new Set(t.model.issues.filter((i) => CIRCULAR.has(i.code) && i.target).map((i) => i.target!));
          for (const [kind, theirs, ours] of [
            ['broken', sd.broken, dtBroken],
            ['circular', sd.circular, dtCircular],
          ] as const) {
            for (const id of theirs) {
              if (ours.has(id)) row.agreed++;
              // Style Dictionary names every token along a broken chain; DTsanity names the one whose reference is missing,
              // and the others are unresolved in its model too.
              else if (kind === 'broken' && t.model.tokens.get(id) && t.model.tokens.get(id)!.resolution !== 'ok') row.chained++;
              else {
                row.onlySd++;
                onlySd.push(`${set} · ${t.name} · ${kind} · \`${id}\``);
              }
            }
            for (const id of ours) {
              if (theirs.has(id)) continue;
              row.onlyDt++;
              onlyDt.push(`${set} · ${t.name} · ${kind} · \`${id}\``);
            }
          }
          row.collisions += sd.collisions.length;
          if (sd.collisions.length) collided.push(`${set} · ${t.name}: ${sd.collisions.length} (${sd.collisions.slice(0, 3).map((c) => `\`${c}\``).join(', ')}${sd.collisions.length > 3 ? ', …' : ''})`);
        }
        for (const k of Object.keys(total) as (keyof typeof total)[]) total[k] += row[k];
        rows.push(`| ${set} | ${row.themes} | ${row.compared}${row.modes ? ` (${row.modes} by mode)` : ''} | ${row.agreed}${row.chained ? ` (+${row.chained})` : ''} | ${row.onlySd} | ${row.onlyDt} | ${row.collisions} |`);
        json[set] = row;
      }
      const md = [
        '# Cross-check: references, theme by theme',
        '',
        'Generated by `npm run crosscheck:references`. For every theme DTsanity finds (legacy formats accepted),',
        '[Style Dictionary](https://styledictionary.com) reads the same files in the same order and resolves every',
        'reference; broken references (a missing token, or a group) and circular ones are matched by token.',
        'A difference points at reference resolution, or at which files DTsanity put in the theme.',
        '',
        `**${total.compared} themes compared** in ${sets.length} sets (${total.modes} of them read from modes inside tokens, where Style Dictionary reads only \`$value\`); ${total.skipped} left out: ${[...skippedWhy].map(([k, n]) => `${k} ${n}`).join(', ') || 'none'}.`,
        '',
        `- Both report: ${total.agreed}, plus ${total.chained} tokens further along a broken chain (Style Dictionary names each; DTsanity names the one whose reference is missing, and shows the rest unresolved).`,
        `- Only Style Dictionary: **${total.onlySd}**. Only DTsanity: **${total.onlyDt}**.`,
        `- Tokens defined twice in a theme’s files (Style Dictionary collisions): ${total.collisions}.`,
        '',
        '| Set | Themes | Compared | Both report (+ along a chain) | Only Style Dictionary | Only DTsanity | Collisions |',
        '|---|---|---|---|---|---|---|',
        ...rows,
        '',
        ...(onlySd.length ? ['## Only Style Dictionary reports', '', ...onlySd.slice(0, SAMPLE * 3).map((x) => `- ${x}`), ''] : []),
        ...(onlyDt.length ? ['## Only DTsanity reports', '', ...onlyDt.slice(0, SAMPLE * 3).map((x) => `- ${x}`), ''] : []),
        ...(collided.length ? ['## Tokens defined twice in a theme', '', 'Later files win, in both tools. Many are intended (a theme file overriding a base); some show files that don’t belong together.', '', ...collided.map((x) => `- ${x}`), ''] : []),
        ...(failed.length ? ['## Themes Style Dictionary couldn’t build', '', ...failed.map((x) => `- ${x}`), ''] : []),
      ];
      writeFileSync(join(ROOT, 'corpus', 'crosscheck-references.md'), md.join('\n'));
      writeFileSync(join(ROOT, 'corpus', 'crosscheck-references.json'), JSON.stringify({ total, sets: json, onlyStyleDictionary: onlySd, onlyDtsanity: onlyDt, failed }, null, 1));
      console.log(md.join('\n').slice(0, 6000));
    },
    60 * 60_000,
  );
});
