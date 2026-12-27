import { LEGACY_EXT } from '../legacy/types';
import { entry, toJS, type JNode, type JObject, type Pos } from '../json/cst';
import { DEFAULT_SETTINGS } from './defaults';
import { closest } from './suggest';
import { isMetaFile } from './format';
import { isSetsToken, modeAlpha, modeValue, modeValues, ownModes } from './modes';
import { withUnit } from '../legacy/values';
import { cssOf, cssToDtcg, toColorJs, type DtcgColor } from '../color/dtcg';
import { amount, computeColor } from '../color/computed';
import { modified, writtenModifier, type Modifier } from '../color/modify';
import type { Category, Fix, Group, Issue, Model, Settings, Severity, SourceFile, ThemeScope, Token } from './types';

/**
 * Build the token model from loaded files: collect tokens and groups,
 * apply `$extends`, then resolve every `{alias}` and `$ref` pointer.
 *
 * Files share one namespace, so a semantic file can reference tokens in a
 * primitives file. Tokens Studio "sets" inside one file share it too: a token's
 * `path` (its alias name) omits the set, while `keyPath` (its location in the
 * file) includes it. Per-theme namespaces arrive with themes.
 */

const ALIAS_RE = /^\{([^{}]+)\}$/;

/** The referenced token id if `v` is a whole-value `{alias}`. */
export function parseAlias(v: unknown): string | undefined {
  return typeof v === 'string' ? ALIAS_RE.exec(v)?.[1] : undefined;
}

/**
 * Whether text holds a `{reference}`. Braces around statements (`@function gap() { @return 1rem; }`) are
 * code: a token's path has no semicolon in it.
 */
export const holdsReference = (s: string): boolean => (s.match(/\{[^{}]+\}/g) ?? []).some((x) => !x.includes(';'));

/** Replace every `{from}` reference inside a value with `{to}`. */
export function replaceRef(v: unknown, from: string, to: string): unknown {
  if (typeof v === 'string') return v.split(`{${from}}`).join(`{${to}}`);
  if (Array.isArray(v)) return v.map((x) => replaceRef(x, from, to));
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) out[k] = replaceRef(x, from, to);
    return out;
  }
  return v;
}

const keyOf = (fileId: string, keyPath: string[]) => `${fileId}\u0000${keyPath.join('\u0000')}`;
export const quote = (id: string) => `“${id || '(root)'}”`;

/**
 * Token set names when the file is a Tokens Studio multi-set file
 * (`$metadata.tokenSetOrder` or `$themes` present), in set order.
 */
export function tokenSets(root: JNode): string[] | undefined {
  if (root.kind !== 'object') return undefined;
  const meta = entry(root, '$metadata')?.value;
  const order = entry(meta, 'tokenSetOrder')?.value;
  if (!order && !entry(root, '$themes')) return undefined;
  const present = root.entries.filter((e) => !e.key.startsWith('$') && e.value.kind === 'object').map((e) => e.key);
  const ordered = order?.kind === 'array' ? order.items.map((i) => (i.value.kind === 'string' ? i.value.value : '')).filter((k) => present.includes(k)) : [];
  return [...new Set([...ordered, ...present])];
}

interface Ctx {
  model: Model;
  scope: ThemeScope;
  order: number;
  byKeyPath: Map<string, Token>;
  groupIds: Set<string>;
}

export function makeIssue(
  severity: Severity,
  category: Category,
  code: string,
  message: string,
  at: { fileId?: string; target?: string; keyPath?: string[]; pos?: Pos | undefined } = {},
  fix?: Fix,
): Issue {
  const issue: Issue = { severity, category, code, message };
  if (at.fileId !== undefined) issue.fileId = at.fileId;
  if (at.target !== undefined) issue.target = at.target;
  if (at.keyPath !== undefined) issue.keyPath = at.keyPath;
  if (at.pos) issue.pos = at.pos;
  if (fix) issue.fix = fix;
  return issue;
}

export function buildModel(files: SourceFile[], settings: Settings = DEFAULT_SETTINGS, scope: ThemeScope = {}): Model {
  const model: Model = { files, settings, tokens: new Map(), groups: [], issues: [] };
  const ctx: Ctx = { model, scope, order: 0, byKeyPath: new Map(), groupIds: new Set() };

  for (const f of files) {
    if (isMetaFile(f)) continue;
    for (const d of f.duplicates) {
      const where = d.path.length ? quote(d.path.join('.')) : 'the root object';
      model.issues.push(
        makeIssue('warning', 'structure', 'duplicate-key', `Appears more than once in ${where}; the last one wins.`, {
          fileId: f.id,
          target: [...d.path, d.key].join('.'),
          pos: d.pos,
        }),
      );
    }
    if (f.doc.root.kind !== 'object') {
      model.issues.push(
        makeIssue('alert', 'structure', 'root-not-object', `The top level is ${f.doc.root.kind === 'array' ? 'a list' : `a ${f.doc.root.kind}`}; DTCG needs an object.`, {
          fileId: f.id,
          pos: f.doc.root.pos,
        }),
      );
      continue;
    }
    if (f.syntax === 'json5' && !/\.(json5|jsonc)$/i.test(f.name)) {
      model.issues.push(
        makeIssue('warning', 'format', 'json5-syntax', `Uses JSON5 syntax (comments, unquoted keys or trailing commas), which most JSON tools can't read. Rename it .json5 or .jsonc, or write strict JSON.`, { fileId: f.id }),
      );
    }
    if (f.format === 'legacy' && !f.converted) {
      const kind = f.legacyKind === 'tokens-studio' ? 'Tokens Studio' : f.legacyKind === 'style-dictionary' ? 'Style Dictionary' : 'legacy';
      model.issues.push(
        makeIssue(
          'alert',
          'format',
          'legacy-format',
          `Uses ${kind} keys (“value”, “type” without “$”).`,
          { fileId: f.id },
          { label: 'Turn on legacy support', setting: { acceptLegacy: true } },
        ),
      );
      continue;
    }
    // One note per token and message: the same expression in several layers of a shadow is one thing to change.
    const noted = new Set<string>();
    for (const note of f.conversionNotes ?? []) {
      const key = `${note.keyPath.join('\u0000')}\u0001${note.message}`;
      if (noted.has(key)) continue;
      noted.add(key);
      model.issues.push(makeIssue('warning', 'format', 'legacy-conversion', note.message, { fileId: f.id, target: note.keyPath.join('.'), keyPath: note.keyPath }));
    }
    const sets = tokenSets(f.doc.root);
    if (sets) {
      const enabled = scope.sets?.[f.id];
      for (const set of sets) {
        if (enabled && !enabled.includes(set)) continue;
        const e = entry(f.doc.root, set)!;
        walkGroup(ctx, f, e.value as JObject, [], [set], undefined, e.pos);
      }
      walkRootProps(ctx, f, f.doc.root);
    } else {
      walkGroup(ctx, f, f.doc.root, [], [], undefined, undefined);
    }
  }

  applyExtends(ctx);
  resolveAll(ctx);
  return model;
}

// ---------------------------------------------------------------------------
// Collection

const str = (n: JNode | undefined) => (n?.kind === 'string' ? n.value : undefined);
const obj = (n: JNode | undefined) => (n?.kind === 'object' ? (toJS(n) as Record<string, unknown>) : undefined);
const deprecation = (n: JNode | undefined) => (n?.kind === 'boolean' || n?.kind === 'string' ? n.value : undefined);

/** In a multi-set file, the root itself is only metadata; register it as a group so rules can check its properties. */
function walkRootProps(ctx: Ctx, f: SourceFile, root: JObject) {
  const g: Group = { id: '', path: [], fileId: f.id, keyPath: [] };
  const description = str(entry(root, '$description')?.value);
  if (description !== undefined) g.description = description;
  ctx.model.groups.push(g);
}

function walkGroup(ctx: Ctx, f: SourceFile, node: JObject, path: string[], keyPath: string[], inheritedType: string | undefined, pos: Pos | undefined) {
  const ownType = str(entry(node, '$type')?.value);
  const type = ownType ?? inheritedType;
  const id = path.join('.');
  const group: Group = { id, path, fileId: f.id, keyPath };
  if (ownType !== undefined) group.type = ownType;
  const description = str(entry(node, '$description')?.value);
  if (description !== undefined) group.description = description;
  const extensions = obj(entry(node, '$extensions')?.value);
  if (extensions) group.extensions = extensions;
  const deprecated = deprecation(entry(node, '$deprecated')?.value);
  if (deprecated !== undefined) group.deprecated = deprecated;
  const ext = str(entry(node, '$extends')?.value);
  if (ext !== undefined) group.extends = ext;
  if (pos) group.pos = pos;
  ctx.model.groups.push(group);
  ctx.groupIds.add(id);

  for (const e of node.entries) {
    const childPath = [...path, e.key];
    const childKeyPath = [...keyPath, e.key];
    if (e.key === '$root') {
      if (e.value.kind === 'object' && entry(e.value, '$value')) addToken(ctx, f, e.value, childPath, childKeyPath, type, e.pos);
      else invalidNode(ctx, f, childPath, childKeyPath, e.pos, '“$root” must be a token with a “$value”.');
      continue;
    }
    if (e.key.startsWith('$')) continue;
    if (e.value.kind !== 'object') {
      invalidNode(ctx, f, childPath, childKeyPath, e.pos, `Expected a token or group, found a ${e.value.kind}. Move data about this group under its “$extensions”.`);
      continue;
    }
    if (entry(e.value, '$value') || (ctx.model.settings.acceptLegacy && entry(e.value, 'sets') && isSetsToken(toJS(e.value) as Record<string, unknown>)))
      addToken(ctx, f, e.value, childPath, childKeyPath, type, e.pos);
    else walkGroup(ctx, f, e.value, childPath, childKeyPath, type, e.pos);
  }
}

function invalidNode(ctx: Ctx, f: SourceFile, path: string[], keyPath: string[], pos: Pos | undefined, message: string) {
  ctx.model.issues.push(makeIssue('alert', 'structure', 'invalid-node', message, { fileId: f.id, target: path.join('.'), keyPath, pos }));
}

function addToken(ctx: Ctx, f: SourceFile, node: JObject, path: string[], keyPath: string[], inheritedType: string | undefined, pos: Pos | undefined) {
  const id = path.join('.');
  // A token with its values per mode in `sets` (legacy formats accepted) has no `$value`: the map stands for it.
  const own = entry(node, '$value') ? '$value' : 'sets';
  let rawValue = toJS(entry(node, own)!.value);
  let valuePath = [own];
  let modeAlphaOf: number | undefined;
  if (ctx.scope.mode !== undefined) {
    const modes = modeValues(obj(entry(node, '$extensions')?.value)) ?? (ctx.model.settings.acceptLegacy ? ownModes({ [own]: rawValue }) : undefined);
    // The theme's own mode, else the modes it builds on, most specific first.
    // An entry with no value of its own (Primer's `{ alpha: 0.2 }`) leaves the token's value as it is.
    const order = modes ? [ctx.scope.mode, ...[...(ctx.scope.modeFallback ?? [])].reverse()].filter((m) => Object.prototype.hasOwnProperty.call(modes.values, m)) : [];
    const mode = order.find((m) => modeValue(modes!.values[m]));
    const v = mode !== undefined ? modeValue(modes!.values[mode]) : undefined;
    if (v) {
      rawValue = v.value;
      valuePath = [...modes!.path, mode!, ...v.path];
    }
    // The alpha of the most specific entry that gives one, up to the entry that gives the value:
    // an entry with a value of its own replaces what the themes it builds on say.
    for (const m of order) {
      const a = modeAlpha(modes!.values[m]);
      if (a !== undefined) {
        modeAlphaOf = a;
        break;
      }
      if (m === mode) break;
    }
  }
  const t: Token = { id, path, fileId: f.id, keyPath, rawValue, valuePath, refs: [], resolution: 'ok', order: ctx.order++ };
  if (modeAlphaOf !== undefined) t.modeAlpha = modeAlphaOf;
  const declaredType = str(entry(node, '$type')?.value);
  if (declaredType !== undefined) t.declaredType = declaredType;
  if (inheritedType !== undefined) t.inheritedType = inheritedType;
  const unit = (entry(node, '$unit') ?? entry(node, 'unit'))?.value;
  if (unit?.kind === 'string') t.unit = unit.value;
  else if (unit?.kind === 'null') t.unit = null;
  const description = str(entry(node, '$description')?.value);
  if (description !== undefined) t.description = description;
  const extensions = obj(entry(node, '$extensions')?.value);
  if (extensions) t.extensions = extensions;
  // A legacy format's own description (a Figma export's attributes.description), kept with the converted token.
  if (t.description === undefined) {
    const legacy = extensions?.[LEGACY_EXT] as { attributes?: { description?: unknown } } | undefined;
    if (typeof legacy?.attributes?.description === 'string') t.description = legacy.attributes.description;
  }
  const deprecated = deprecation(entry(node, '$deprecated')?.value);
  if (deprecated !== undefined) t.deprecated = deprecated;
  const alias = parseAlias(rawValue);
  if (alias !== undefined) t.aliasOf = alias;
  if (pos) t.pos = pos;

  const prev = ctx.model.tokens.get(id);
  const sameKey = prev && prev.fileId === f.id && prev.keyPath.join('\u0000') === keyPath.join('\u0000');
  const overlay = prev && prev.fileId !== f.id && ctx.scope.overlays?.includes(f.id);
  if (prev && !prev.extendedFrom && !sameKey && !overlay) {
    const where = (x: { fileId: string; keyPath: string[]; path: string[] }) => {
      const name = ctx.model.files.find((file) => file.id === x.fileId)?.name ?? 'another file';
      const set = x.keyPath.length > x.path.length ? x.keyPath[0] : undefined;
      return set ? `set “${set}” of ${name}` : name;
    };
    ctx.model.issues.push(
      makeIssue('warning', 'structure', 'duplicate-path', `In ${where(prev)} and ${where(t)}; ${where(t)} wins.`, {
        fileId: f.id,
        target: id,
        keyPath,
        pos,
      }),
    );
  }
  ctx.model.tokens.set(id, t);
  ctx.byKeyPath.set(keyOf(f.id, keyPath), t);
}

// ---------------------------------------------------------------------------
// $extends

function applyExtends(ctx: Ctx) {
  const { model } = ctx;
  const byId = new Map<string, Group[]>();
  for (const g of model.groups) byId.set(g.id, [...(byId.get(g.id) ?? []), g]);
  const done = new Set<Group>();
  const active = new Set<Group>();

  const report = (g: Group, code: string, message: string) => {
    model.issues.push(makeIssue('alert', 'references', code, message, { fileId: g.fileId, target: g.id, keyPath: g.keyPath, pos: g.pos }));
  };

  const run = (g: Group) => {
    if (done.has(g)) return;
    if (active.has(g)) {
      report(g, 'circular-extends', `Extends itself through a chain of “$extends”.`);
      return;
    }
    active.add(g);
    const target = parseAlias(g.extends);
    if (target === undefined) {
      report(g, 'invalid-extends', `Must be a reference like "{group.name}".`);
    } else if (!byId.has(target)) {
      if (model.tokens.has(target)) {
        report(g, 'extends-token', `${quote(target)} is a token; “$extends” takes a group.`);
      } else {
        const hint = closest(target, byId.keys());
        report(g, 'unresolved-extends', `${quote(target)} doesn't exist.${hint ? ` Did you mean ${quote(hint)}?` : ''}`);
      }
    } else {
      for (const tg of byId.get(target)!) if (tg.extends !== undefined) run(tg);
      const depth = target === '' ? 0 : target.split('.').length;
      const prefix = target === '' ? '' : `${target}.`;
      const sources = [...model.tokens.values()].filter((t) => t.id.startsWith(prefix));
      for (const s of sources) {
        const path = [...g.path, ...s.path.slice(depth)];
        const id = path.join('.');
        if (model.tokens.has(id)) continue;
        model.tokens.set(id, { ...s, id, path, refs: [], extendedFrom: s.extendedFrom ?? s.id, order: ctx.order++ });
      }
    }
    active.delete(g);
    done.add(g);
  };

  for (const g of model.groups) if (g.extends !== undefined) run(g);
}

// ---------------------------------------------------------------------------
// Resolution

interface Status {
  broken: boolean;
}

/** How many names a reference's path has. */
const depth = (id: string) => id.split('.').filter(Boolean).length;

/** A resolved color with its alpha replaced; any other value as it is. A CSS color string counts only when legacy values are read. */
function withAlpha(v: unknown, alpha: number, css: boolean): unknown {
  if (v && typeof v === 'object' && !Array.isArray(v) && 'colorSpace' in v && 'components' in v) return { ...v, alpha };
  if (css && typeof v === 'string') {
    const c = cssToDtcg(v);
    if (c) return { ...c, alpha };
  }
  return v;
}

function resolveAll(ctx: Ctx) {
  const { model } = ctx;
  const stack: string[] = [];
  const resolved = new Set<string>();
  const cycles = new Set<string>();

  // Tokens copied by $extends repeat their source's problems; report only the source.
  const report = (owner: Token, code: string, message: string, fix?: Fix) => {
    if (owner.extendedFrom) return;
    model.issues.push(makeIssue('alert', 'references', code, message, { fileId: owner.fileId, target: owner.id, keyPath: owner.keyPath, pos: owner.pos }, fix));
  };

  const resolveToken = (id: string): Token | undefined => {
    const t = model.tokens.get(id)!;
    if (resolved.has(id)) return t;
    const at = stack.indexOf(id);
    if (at !== -1) {
      const cycle = [...stack.slice(at), id];
      const key = [...new Set(cycle)].sort().join('\u0000');
      if (!cycles.has(key)) {
        cycles.add(key);
        report(t, 'circular-reference', `${cycle.map((c) => `{${c}}`).join(' → ')}`);
      }
      return undefined;
    }
    stack.push(id);
    const st: Status = { broken: false };
    t.refs = [];
    delete t.computedFrom;
    delete t.modifier;
    const value = resolveValue(t, t.rawValue, st, true);
    stack.pop();
    if (st.broken) {
      t.resolution = 'broken';
      delete t.value;
    } else {
      t.resolution = 'ok';
      t.value = t.modeAlpha === undefined ? value : withAlpha(value, t.modeAlpha, model.settings.acceptLegacy);
    }
    const target = t.aliasOf ? model.tokens.get(t.aliasOf) : undefined;
    const type = t.declaredType ?? t.inheritedType ?? target?.type;
    if (type !== undefined) t.type = type;
    // A size whose unit is written beside it is read with it, here and by whatever references it.
    if (t.unit !== undefined && !target && t.resolution === 'ok' && type !== 'number' && type !== 'fontWeight') t.value = withUnit(t.value, t.unit) ?? t.value;
    const modifier = t.type === 'color' && t.resolution === 'ok' ? modifierOf(t, [id]) : undefined;
    const shown = modifier && modified(t.value, modifier);
    if (shown) {
      t.modifier = modifier;
      t.value = shown;
    }
    const own = t.declaredType ?? t.inheritedType;
    if (own && target?.type && own !== target.type && t.resolution === 'ok' && !t.extendedFrom) {
      // Removing the token's own $type helps only if what remains (group type or the reference's type) matches.
      const canFix = t.declaredType !== undefined && (t.inheritedType === undefined || t.inheritedType === target.type);
      const fix: Fix | undefined = canFix
        ? {
            label: `Remove “$type” so it follows ${quote(target.id)}`,
            preview: { before: `"$type": "${t.declaredType}"`, after: `type "${target.type}"` },
            edits: [{ fileId: t.fileId, path: [...t.keyPath, '$type'], delete: true }],
          }
        : undefined;
      model.issues.push(
        makeIssue(
          'warning',
          'types',
          'alias-type-mismatch',
          `Is “${own}”, but {${target.id}} is “${target.type}”.`,
          { fileId: t.fileId, target: t.id, keyPath: t.keyPath, pos: t.pos },
          fix,
        ),
      );
    }
    resolved.add(id);
    return t;
  };

  const refToken = (owner: Token, targetId: string, st: Status): unknown => {
    owner.refs.push(targetId);
    if (!model.tokens.has(targetId)) {
      st.broken = true;
      if (ctx.groupIds.has(targetId)) {
        const root = model.tokens.has(`${targetId}.$root`) ? `${targetId}.$root` : undefined;
        report(
          owner,
          'reference-to-group',
          `{${targetId}} is a group.${root ? ` Did you mean its root token {${root}}?` : ' Point at one of the tokens in it; which one is a design choice.'}`,
          root ? refFix(owner, targetId, root) : undefined,
        );
      } else {
        // `{ref.size.sm}` where the token is `size.sm`: the script that builds the tokens often puts each tier's files
        // under a name of its own. The reference is right there, and would break without its prefix, so there is no fix.
        const dot = targetId.indexOf('.');
        const bare = targetId.slice(dot + 1);
        if (dot > 0 && model.tokens.has(bare)) {
          report(owner, 'unresolved-reference', `{${targetId}} doesn't exist, but {${bare}} does. “${targetId.slice(0, dot + 1)}” may be a prefix added when the tokens are built.`);
          return undefined;
        }
        const hint = closest(targetId, model.tokens.keys());
        // A typo misspells a name; one with fewer parts may have lost a prefix like that too.
        const typo = hint !== undefined && depth(hint) >= depth(targetId);
        report(
          owner,
          'unresolved-reference',
          `{${targetId}} doesn't exist.${hint ? ` Did you mean {${hint}}?` : ''}`,
          typo ? refFix(owner, targetId, hint) : undefined,
        );
      }
      return undefined;
    }
    const r = resolveToken(targetId);
    if (!r || r.resolution === 'broken') {
      st.broken = true;
      return undefined;
    }
    return r.value;
  };

  const refFix = (owner: Token, from: string, to: string): Fix => ({
    label: `Use {${to}}`,
    preview: { before: `{${from}}`, after: `{${to}}` },
    edits: [{ fileId: owner.fileId, path: [...owner.keyPath, ...owner.valuePath], value: replaceRef(owner.rawValue, from, to) }],
  });

  const resolvePointer = (owner: Token, ref: string, st: Status, whole: boolean): unknown => {
    const fail = (code: string, message: string) => {
      st.broken = true;
      report(owner, code, message);
      return undefined;
    };
    const hash = ref.indexOf('#');
    if (hash === -1) return fail('invalid-ref', `Must be a JSON Pointer like "#/color/blue/$value".`);
    const fileName = ref.slice(0, hash);
    const own = model.files.find((f) => f.id === owner.fileId)!;
    const file = fileName ? findFile(model.files, fileName, own.name) : own;
    if (!file) return fail('unresolved-ref', `“${fileName}” isn't loaded.`);
    const frag = ref.slice(hash + 1);
    if (frag !== '' && !frag.startsWith('/')) return fail('invalid-ref', `Must start with "#/".`);
    let segs: string[];
    try {
      segs = frag === '' ? [] : frag.slice(1).split('/').map((s) => decodeURIComponent(s).replace(/~1/g, '/').replace(/~0/g, '~'));
    } catch {
      return fail('invalid-ref', `Not a valid JSON Pointer.`);
    }
    const missing = () => fail('unresolved-ref', `"${ref}" doesn't exist.`);

    // "#/…" points into the document the set resolves to: every file of the theme
    // merged in order (DTCG resolver), as references do. Carbon's theme files point
    // at its palette file this way. A token defined in more than one file is the one
    // that wins in the merge; a pointer to another file reads that file.
    const tokenAt = (k: number) => (fileName ? ctx.byKeyPath.get(keyOf(file.id, segs.slice(0, k))) : (model.tokens.get(segs.slice(0, k).join('.')) ?? ctx.byKeyPath.get(keyOf(file.id, segs.slice(0, k)))));
    for (let k = segs.length; k >= 1; k--) {
      const tok = tokenAt(k);
      if (!tok) continue;
      const rest = segs.slice(k);
      if (rest.length > 0 && rest[0] !== '$value') break;
      owner.refs.push(tok.id);
      if (whole && rest.length <= 1) owner.aliasOf = tok.id;
      const r = resolveToken(tok.id);
      if (!r || r.resolution === 'broken') {
        st.broken = true;
        return undefined;
      }
      const v = indexValue(r.value, rest.slice(1));
      return v === undefined ? missing() : v;
    }
    const node = pointerGet(file.doc.root, segs) ?? (fileName ? undefined : [...model.files].reverse().map((f) => pointerGet(f.doc.root, segs)).find(Boolean));
    if (!node) return missing();
    return resolveValue(owner, toJS(node), st, false);
  };

  const resolveValue = (owner: Token, v: unknown, st: Status, whole: boolean): unknown => {
    const alias = parseAlias(v);
    if (alias !== undefined) return refToken(owner, alias, st);
    if (Array.isArray(v)) return v.map((x) => resolveValue(owner, x, st, false));
    if (v && typeof v === 'object') {
      const o = v as Record<string, unknown>;
      const keys = Object.keys(o);
      if (keys.length === 1 && keys[0] === '$ref' && typeof o.$ref === 'string') return resolvePointer(owner, o.$ref, st, whole);
      const out: Record<string, unknown> = {};
      for (const k of keys) {
        Object.defineProperty(out, k, { value: resolveValue(owner, o[k], st, false), enumerable: true, writable: true, configurable: true });
      }
      return out;
    }
    if (model.settings.acceptLegacy && typeof v === 'string' && holdsReference(v)) {
      const text = written(v, []);
      const color = text === undefined ? undefined : computeColor(text);
      if (color) {
        owner.computedFrom = [...new Set([...(owner.computedFrom ?? []), ...[...v.matchAll(/\{([^{}]+)\}/g)].map((m) => m[1]!)])];
        return color;
      }
    }
    return v;
  };

  /** Text with each reference replaced by what that token holds, down to values. Undefined where one leads nowhere, or back. */
  const written = (v: string, via: string[]): string | undefined => {
    let ok = true;
    const text = v.replace(/\{([^{}]+)\}/g, (_, id: string) => {
      const t = via.includes(id) ? undefined : model.tokens.get(id);
      const raw = t && modifierOf(t, [...via, id]) ? colorAt(`{${id}}`, via) : t?.rawValue;
      const own = typeof raw === 'string' ? written(raw, [...via, id]) : typeof raw === 'number' ? String(raw) : cssOf(raw);
      if (own === undefined) ok = false;
      // Its own sum stays a unit in the formula around it.
      return own !== undefined && /\s[-+*/]\s/.test(own) && !/^[a-z-]+\(/i.test(own) ? `(${own})` : (own ?? '');
    });
    return ok ? text : undefined;
  };

  /**
   * A token's Tokens Studio modifier with its references followed, with legacy formats on. Undefined where part of it can't
   * be told: the color is then read as it is, as Tokens Studio's own transform leaves it. Nothing is reported from here.
   */
  const modifierOf = (t: Token, via: string[]): Modifier | undefined => {
    const m = model.settings.acceptLegacy && t.valuePath[0] === '$value' ? writtenModifier(t.extensions) : undefined;
    if (!m) return undefined;
    const text = written(m.value, via);
    const a = text === undefined ? undefined : amount(text);
    // An amount taken from an opacity token may be a percentage (Tokens Studio writes those so); one written here can't.
    if (!a || (a.unit && (a.unit !== '%' || text === m.value))) return undefined;
    const color = m.color === undefined ? undefined : colorAt(m.color, via);
    if (m.type === 'mix' && !color) return undefined;
    return { type: m.type, amount: a.unit ? a.n / 100 : a.n, space: m.space, ...(color ? { color } : {}) };
  };

  /** The color some text gives: a color, a formula, or a reference with every modifier on the way. */
  const colorAt = (v: string, via: string[]): DtcgColor | undefined => {
    const id = parseAlias(v);
    if (id === undefined) {
      const text = written(v, via);
      return text === undefined ? undefined : computeColor(text);
    }
    const t = via.includes(id) ? undefined : model.tokens.get(id);
    if (!t) return undefined;
    const raw = t.rawValue;
    const own = typeof raw === 'string' ? colorAt(raw, [...via, id]) : toColorJs(raw) ? (raw as DtcgColor) : undefined;
    const m = own && modifierOf(t, [...via, id]);
    return m ? modified(own, m) : own;
  };

  for (const id of model.tokens.keys()) resolveToken(id);
}

/**
 * The loaded file a reference names: by its path relative to the referring
 * file ("../colors/colors.tokens.json"); else, when files were loaded in
 * another layout, by the longest end of that path (down to the file name)
 * that only one loaded file ends with.
 */
export function findFile<F extends { name: string }>(files: readonly F[], ref: string, from: string): F | undefined {
  const exact = files.find((f) => f.name === resolvePath(from, ref));
  if (exact) return exact;
  const parts = ref.split('/').filter((p) => p !== '..' && p !== '.' && p !== '');
  for (let i = 0; i < parts.length; i++) {
    const tail = parts.slice(i).join('/');
    const ends = files.filter((f) => f.name === tail || f.name.endsWith(`/${tail}`));
    if (ends.length === 1) return ends[0];
    if (ends.length > 1) return undefined;
  }
  return undefined;
}

/** `rel` resolved against the folder of `from`, both slash-separated paths. */
export function resolvePath(from: string, rel: string): string {
  const parts = from.split('/').slice(0, -1);
  for (const seg of rel.split('/')) {
    if (seg === '..') parts.pop();
    else if (seg !== '.' && seg !== '') parts.push(seg);
  }
  return parts.join('/');
}

function pointerGet(root: JNode, segs: string[]): JNode | undefined {
  let cur: JNode | undefined = root;
  for (const s of segs) {
    if (!cur) return undefined;
    if (cur.kind === 'array') cur = /^\d+$/.test(s) ? cur.items[Number(s)]?.value : undefined;
    else cur = entry(cur, s)?.value;
  }
  return cur;
}

function indexValue(v: unknown, segs: string[]): unknown {
  let cur = v;
  for (const s of segs) {
    if (cur === null || typeof cur !== 'object') return undefined;
    if (Array.isArray(cur)) cur = /^\d+$/.test(s) ? cur[Number(s)] : undefined;
    else cur = Object.prototype.hasOwnProperty.call(cur, s) ? (cur as Record<string, unknown>)[s] : undefined;
  }
  return cur;
}
