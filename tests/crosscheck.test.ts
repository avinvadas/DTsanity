import { mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import JSON5 from 'json5';
import { defineConfig, Logger, parse, RECOMMENDED_CONFIG } from '@terrazzo/parser';
import { describe, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/model/defaults';
import { folderFiles, loadFolder } from './oracle/loads';

/**
 * Cross-check: DTsanity's findings next to another validator's, token by
 * token, on the sample sets (npm run crosscheck). The other validator is
 * Terrazzo's DTCG parser and its recommended lint rules, run file by file, so
 * a theme's files never collide. It is an independent reading of the same
 * standard: where the two agree, both are probably right; where they differ,
 * one of them is wrong, and the report lists those tokens for review.
 *
 * Runs only when asked; writes corpus/crosscheck.md and corpus/crosscheck.json.
 */

const RUN = process.env.CROSSCHECK;
const ROOT = resolve(__dirname, '..');
const SETS = (process.env.CROSSCHECK_SETS ?? '').split(',').filter(Boolean);

type Loc = { start: { offset: number }; end: { offset: number } };
type Node = { loc?: Loc };
interface Entry {
  group?: string;
  label?: string;
  message: string;
  node?: Node;
}
interface Hit {
  file: string;
  token: string;
  /** "rule: message shape", quoted parts and numbers taken out. */
  kind: string;
  message: string;
}

const shape = (m: string) =>
  m
    .replace(/^[\w.$@-]+: /, '')
    .replace(/[“"'`][^“”"'`]*[”"'`]/g, '…')
    .replace(/\d+(\.\d+)?/g, 'n')
    .split(/[.\n]/)[0]!
    .slice(0, 70);

/** Terrazzo's findings for one file, each tied to the token it is in. */
async function terrazzo(dir: string, name: string, text: string): Promise<{ hits: Hit[]; ids: string[]; refs: Set<string>; aside: number; failed?: string }> {
  let data: unknown;
  try {
    data = JSON5.parse(text);
  } catch {
    return { hits: [], ids: [], refs: new Set(), aside: 0, failed: 'not JSON' };
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { hits: [], ids: [], refs: new Set(), aside: 0, failed: 'not an object' };
  const got: Entry[] = [];
  class Collect extends Logger {
    override error(...es: Entry[]) {
      got.push(...es);
    }
    override warn(...es: Entry[]) {
      got.push(...es);
    }
    override info() {}
    override debug() {}
  }
  const config = defineConfig(
    { lint: { rules: { ...RECOMMENDED_CONFIG, 'core/consistent-naming': 'off', 'core/required-type': 'error' } } },
    { cwd: pathToFileURL(dir + '/') },
  );
  // Written out as plain JSON, so JSON5 and JSONC files are read the same way; positions are mapped to tokens, not lines.
  const src = JSON.stringify(data, null, 2);
  let tokens: Record<string, { source?: { node?: Node } }> = {};
  let failed: string | undefined;
  try {
    const r = await parse([{ filename: pathToFileURL(join(dir, name.replace(/\.json[5c]$/, '.json'))), src }], {
      config,
      logger: new Collect({ level: 'warn' }),
      continueOnError: true,
      // References across files are left to DTsanity's themes; this compares what one file says.
      resolveAliases: false,
    } as never);
    tokens = r.tokens as never;
  } catch (e) {
    failed = (e as Error).message.split('\n')[0]!.slice(0, 160);
  }
  const spans = Object.entries(tokens)
    .map(([id, t]) => ({ id, loc: t.source?.node?.loc }))
    .filter((s): s is { id: string; loc: Loc } => !!s.loc)
    .sort((a, b) => b.loc.start.offset - a.loc.start.offset);
  const owner = (n?: Node) => {
    const at = n?.loc?.start.offset;
    if (at === undefined) return '';
    return spans.find((s) => s.loc.start.offset <= at && at <= s.loc.end.offset)?.id ?? '';
  };
  // References aren't resolved here, so a value that holds one can't be judged: Terrazzo reads "{a.b}" as the value itself.
  const valueOf = (id: string) => id.split('.').reduce<any>((o, k) => (o && typeof o === 'object' ? o[k] : undefined), data)?.$value;
  const holdsRef = (v: unknown): boolean =>
    typeof v === 'string'
      ? /\{[^{}]+\}/.test(v)
      : !!v && typeof v === 'object' && Object.entries(v).some(([k, x]) => k === '$ref' || holdsRef(x));
  const refs = new Set(Object.keys(tokens).filter((id) => holdsRef(valueOf(id))));
  const hits: Hit[] = [];
  let aside = 0;
  for (const e of got) {
    if (e.group === 'lint' && e.label === 'lint') continue; // the "n errors" summary
    // Lookups across files ($ref, aliases) fail when files are read one at a time.
    if (refs.has(owner(e.node).replace(/\.\$modes\..*$/, '')) || e.label === 'resolver' || /alias/i.test(e.message)) {
      aside++;
      continue;
    }
    const rule = e.group === 'lint' ? e.label! : `parser ${e.label ?? ''}`.trim();
    // Terrazzo reads a token's "$modes" entries as tokens of their own; DTsanity reports them on the token.
    hits.push({ file: name, token: owner(e.node).replace(/\.\$modes\..*$/, ''), kind: `${rule}: ${shape(e.message)}`, message: e.message.split('\n')[0]!.slice(0, 200) });
  }
  return { hits, ids: Object.keys(tokens), refs, aside, failed };
}

/** DTsanity's checks that read what Terrazzo reads: a token's format, type and value. */
const COMPARABLE = new Set(['invalid-value', 'legacy-value', 'missing-type', 'unknown-type', 'invalid-type-property', 'legacy-property', 'token-has-children']);

const SAMPLE = 6;

describe.skipIf(!RUN)('cross-check with another validator', () => {
  it(
    'lists where DTsanity and Terrazzo agree and differ, token by token',
    async () => {
      const sets = SETS.length ? SETS : listSets();
      const json: Record<string, unknown> = {};
      // Terrazzo finding → DTsanity checks on the same token (any check, for reading the pairing)
      const both = new Map<string, Map<string, number>>();
      const tzOnly = new Map<string, Hit[]>();
      const dtOnly = new Map<string, { file: string; token: string; message: string }[]>();
      const unplaced = new Map<string, number>();
      const rows: string[] = [];
      for (const set of sets) {
        const dir = join(ROOT, 'samples', set);
        const files = folderFiles(dir);
        const tz: Hit[] = [];
        let tzTokens = 0;
        let aside = 0;
        const failed: string[] = [];
        const ids = new Map<string, Map<string, string[]>>(); // file → last name part → Terrazzo ids
        const refs = new Set<string>();
        for (const f of files) {
          const r = await terrazzo(dir, f.name, f.text);
          tz.push(...r.hits);
          tzTokens += r.ids.length;
          aside += r.aside;
          if (r.failed) failed.push(`${f.name}: ${r.failed}`);
          const byLast = new Map<string, string[]>();
          for (const id of r.ids) byLast.set(id.split('.').pop()!, [...(byLast.get(id.split('.').pop()!) ?? []), id]);
          ids.set(f.name, byLast);
          for (const id of r.refs) refs.add(`${f.name} | ${id}`);
        }
        // Terrazzo keeps a Tokens Studio set's name in the id ("core.post.color"); DTsanity doesn't ("post.color").
        const tzId = (file: string, place: string) =>         {
          const cands = ids.get(file)?.get(place.split('.').pop()!) ?? [];
          return cands.includes(place) ? place : cands.filter((id) => id.endsWith(`.${place}`)).sort((a, b) => a.length - b.length)[0];
        };
        const dt = loadFolder(dir, DEFAULT_SETTINGS).all.filter((x) => x.file && x.place);
        const tokens = new Map<string, { tz: Hit[]; dt: typeof dt }>();
        const at = (k: string) => tokens.get(k) ?? tokens.set(k, { tz: [], dt: [] }).get(k)!;
        let notRead = 0;
        let dtAside = 0;
        for (const x of dt) {
          // A token's stray key ("token-has-children") is reported at the key; Terrazzo knows the token.
          const id = tzId(x.file, x.place) ?? (x.place.includes('.') ? tzId(x.file, x.place.slice(0, x.place.lastIndexOf('.'))) : undefined);
          if (!id) {
            if (COMPARABLE.has(x.rule)) notRead++;
            continue;
          }
          if (refs.has(`${x.file} | ${id}`)) {
            if (COMPARABLE.has(x.rule)) dtAside++;
            continue;
          }
          at(`${x.file} | ${id}`).dt.push(x);
        }
        for (const h of tz) {
          if (!h.token) unplaced.set(h.kind, (unplaced.get(h.kind) ?? 0) + 1);
          else at(`${h.file} | ${h.token}`).tz.push(h);
        }
        let agreed = 0;
        let onlyTz = 0;
        let onlyDt = 0;
        for (const { tz: hs, dt: ds } of tokens.values()) {
          const comparable = ds.filter((d) => COMPARABLE.has(d.rule));
          for (const h of hs) {
            const m = both.get(h.kind) ?? new Map<string, number>();
            const rules = new Set(ds.map((d) => d.rule));
            for (const r of rules) m.set(r, (m.get(r) ?? 0) + 1);
            if (!rules.size) m.set('—', (m.get('—') ?? 0) + 1);
            both.set(h.kind, m);
          }
          if (hs.length && comparable.length) agreed++;
          else if (hs.length) {
            onlyTz++;
            for (const h of hs) tzOnly.set(h.kind, [...(tzOnly.get(h.kind) ?? []), h]);
          } else if (comparable.length) {
            onlyDt++;
            for (const d of comparable) dtOnly.set(d.rule, [...(dtOnly.get(d.rule) ?? []), { file: d.file, token: d.place, message: d.message }]);
          }
        }
        rows.push(`| ${set} | ${files.length} | ${tzTokens} | ${agreed} | ${onlyTz} | ${onlyDt} | ${aside} / ${dtAside} | ${notRead} | ${failed.length} |`);
        json[set] = { files: files.length, terrazzoTokens: tzTokens, agreed, onlyTerrazzo: onlyTz, onlyDtsanity: onlyDt, setAside: { terrazzo: aside, dtsanity: dtAside }, notReadByTerrazzo: notRead, failed };
      }
      const out = [
        '# Cross-check: DTsanity and Terrazzo',
        '',
        'Generated by `npm run crosscheck`. Each sample set is read by DTsanity (default settings) and by',
        `[Terrazzo](https://terrazzo.app)’s DTCG parser with its recommended lint rules plus \`required-type\``,
        '(file by file, references not resolved), and their findings are matched by file and token. Terrazzo’s',
        'findings on a token whose value holds a reference are set aside: unresolved, it reads the reference as the value.',
        'Where they differ, one of them is wrong: each difference is a finding to review, not a score.',
        '',
        '## By set',
        '',
        'Counted in tokens. DTsanity’s side counts only its checks of format, type and value',
        `(${[...COMPARABLE].join(', ')}); its other checks have no counterpart in Terrazzo.`,
        '',
        '| Set | Files | Tokens Terrazzo read | Both flag | Only Terrazzo flags | Only DTsanity flags | Set aside, references (Terrazzo / DTsanity) | DTsanity findings on tokens Terrazzo didn’t read | Files Terrazzo couldn’t read |',
        '|---|---|---|---|---|---|---|---|---|',
        ...rows,
        '',
        '## What DTsanity says where Terrazzo speaks',
        '',
        'Each Terrazzo finding, and the DTsanity checks on the same token (— : none).',
        '',
        ...[...both]
          .sort((a, b) => sum(b[1]) - sum(a[1]))
          .map(([k, m]) => `- **${k}** (${sum(m)}): ${[...m].sort((a, b) => b[1] - a[1]).map(([r, n]) => `${r} ${n}`).join(', ')}`),
        '',
        ...(unplaced.size ? ['## Terrazzo findings not tied to a token', '', ...[...unplaced].map(([k, n]) => `- ${k} (${n})`), ''] : []),
        '## Only Terrazzo flags',
        '',
        ...[...tzOnly]
          .sort((a, b) => b[1].length - a[1].length)
          .flatMap(([k, hs]) => [`### ${k} (${hs.length})`, '', ...hs.slice(0, SAMPLE).map((h) => `- ${h.file} · \`${h.token}\`: ${h.message}`), '']),
        '## Only DTsanity flags (no Terrazzo finding on the token)',
        '',
        ...[...dtOnly]
          .sort((a, b) => b[1].length - a[1].length)
          .flatMap(([k, ds]) => [`### ${k} (${ds.length})`, '', ...ds.slice(0, SAMPLE).map((d) => `- ${d.file} · \`${d.token}\`: ${d.message}`), '']),
      ];
      mkdirSync(join(ROOT, 'corpus'), { recursive: true });
      writeFileSync(join(ROOT, 'corpus', 'crosscheck.md'), out.join('\n'));
      writeFileSync(join(ROOT, 'corpus', 'crosscheck.json'), JSON.stringify(json, null, 1));
      console.log(out.slice(0, 40 + sets.length).join('\n'));
    },
    30 * 60_000,
  );
});

const sum = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b, 0);

function listSets(): string[] {
  const d = join(ROOT, 'samples');
  return readdirSync(d)
    .filter((n) => statSync(join(d, n)).isDirectory())
    .sort();
}
