import { entry, isInline, reshape, setChild, toJS, type JDoc, type JEntry, type JNode, type JObject, type JStyle } from '../json/cst';
import type { ConversionNote, LegacyKind } from '../model/types';
import { DTCG_TYPES, LEGACY_EXT, LEGACY_EXT_OLD, LEGACY_TO_DTCG, TOKENS_STUDIO_TYPES, VALUE_EXTRAS } from './types';
import { addValueSuffix, convertLegacyValue, looksLikeColor, toLegacyValue, withUnit } from './values';

/**
 * Converting whole legacy documents (Tokens Studio, Style Dictionary v3) to
 * DTCG and back. Both directions edit the concrete syntax tree in place:
 * keys are renamed where they stand and values are rewritten with the
 * surrounding formatting, so the converted file still looks like the original.
 */

const DTCG = new Set<string>(DTCG_TYPES);

/** A legacy token: an object with `value` and no `$value`, whose `value` isn't a group of tokens. */
export function isLegacyToken(n: JNode): boolean {
  if (n.kind !== 'object' || entry(n, '$value')) return false;
  const v = entry(n, 'value')?.value;
  if (!v) return false;
  if (v.kind === 'object') return !v.entries.some((e) => e.value.kind === 'object' && entry(e.value, 'value') && !isUnitValue(e.value));
  return true;
}

/**
 * Whether a legacy file looks like design tokens rather than other JSON that
 * happens to use a "value" key (a form, a config, a translation): some token
 * gives a type, or a value a token would hold (a color, a size, a number, a
 * reference). One is enough; none means it isn't a token file.
 */
export function looksLikeLegacyTokens(root: JNode): boolean {
  const TOKEN_VALUE = /^\s*(#[0-9a-f]{3,8}|(rgb|hsl|oklch|oklab|lab|lch|color)a?\(|-?(?:\d+(?:\.\d+)?|\.\d+)(px|rem|em|%|ms|s|pt|dp|vw|vh)?\s*$|\{[^{}]+\})/i;
  let found = false;
  const visit = (n: JNode): void => {
    if (found || n.kind !== 'object') {
      if (!found && n.kind === 'array') for (const it of n.items) visit(it.value);
      return;
    }
    if (isLegacyToken(n)) {
      const v = entry(n, 'value')!.value;
      if (entry(n, 'type') || v.kind === 'number' || v.kind === 'object' || (v.kind === 'string' && TOKEN_VALUE.test(v.value))) found = true;
      return;
    }
    for (const e of n.entries) visit(e.value);
  };
  visit(root);
  return found;
}

/** A DTCG dimension or duration (`{ "value": 4, "unit": "px" }`) inside a composite value: a value, not a nested token. */
function isUnitValue(n: JNode): boolean {
  if (n.kind !== 'object' || n.entries.length !== 2) return false;
  return entry(n, 'value')?.value.kind === 'number' && entry(n, 'unit')?.value.kind === 'string';
}

export function detectLegacyKind(root: JNode): LegacyKind {
  if (root.kind === 'object' && (entry(root, '$themes') || entry(root, '$metadata'))) return 'tokens-studio';
  let studio = false;
  const visit = (n: JNode) => {
    if (studio || n.kind !== 'object') return;
    if (isLegacyToken(n)) {
      const t = entry(n, 'type')?.value;
      if (t?.kind === 'string' && TOKENS_STUDIO_TYPES.has(t.value)) studio = true;
      return;
    }
    for (const e of n.entries) visit(e.value);
  };
  visit(root);
  return studio ? 'tokens-studio' : 'style-dictionary';
}

function rename(e: JEntry, key: string): JEntry {
  const { rawKey: _raw, ...rest } = e;
  return { ...rest, key };
}

/** After dropping or adding entries, restore the original separator whitespace pattern. */
function withEntries(original: JObject, entries: JEntry[]): JObject {
  const src = original.entries;
  if (entries.length === 0) return { ...original, entries, inner: '' };
  const firstBefore = src[0]!.before;
  const midBefore = (src[1] ?? src[0]!).before;
  const midAfter = src.length > 1 ? src[0]!.after : '';
  const lastAfter = src[src.length - 1]!.after;
  return {
    ...original,
    entries: entries.map((e, i) => ({
      ...e,
      before: i === 0 ? firstBefore : midBefore,
      after: i === entries.length - 1 ? lastAfter : midAfter,
    })),
  };
}

function mergeExtension(obj: JObject, data: Record<string, unknown>, depth: number, style: JStyle): JObject {
  const current = entry(obj, '$extensions')?.value;
  const ext = current?.kind === 'object' ? (toJS(current) as Record<string, unknown>) : {};
  return setChild(obj, '$extensions', { ...ext, [LEGACY_EXT]: data }, depth, style);
}

// ---------------------------------------------------------------------------
// Legacy → DTCG

/** Types whose value has a unit. */
const SIZED = new Set(['dimension', 'duration']);

export function legacyToDtcg(doc: JDoc): { doc: JDoc; notes: ConversionNote[] } {
  const notes: ConversionNote[] = [];
  const style = doc.style;
  const bare = detectLegacyKind(doc.root) === 'tokens-studio' ? 'px' : 'unclear';

  const token = (node: JObject, keyPath: string[], depth: number): JObject => {
    const legacyType = entry(node, 'type')?.value;
    const typeName = legacyType?.kind === 'string' ? legacyType.value : undefined;
    const written = toJS(entry(node, 'value')!.value);
    const unit = entry(node, 'unit')?.value;
    // `"value": 0.75, "unit": "rem"`: the number is in that unit, not in px.
    const sized = SIZED.has(LEGACY_TO_DTCG[typeName ?? ''] ?? typeName ?? '');
    const read = sized && (unit?.kind === 'string' || unit?.kind === 'null') ? withUnit(written, unit.kind === 'string' ? unit.value : null) : written;
    // The two disagree, or the unit is said to be none: both stay as they are, for the checks to report.
    const unclear = read === undefined;
    const rawValue = read ?? written;
    let dtcgType = typeName !== undefined ? LEGACY_TO_DTCG[typeName] : undefined;
    // Untyped Style Dictionary colors are unambiguous; type them so they convert.
    if (typeName === undefined && looksLikeColor(rawValue)) dtcgType = 'color';
    const note = (message: string) => notes.push({ keyPath, message });
    const extras: Record<string, unknown> = {};
    if (typeName !== undefined && dtcgType !== typeName) extras.type = typeName;
    const hasDescription = !!entry(node, 'description');
    const inline = isInline(node);
    let typeWritten = false;

    const out: JEntry[] = [];
    for (const e of node.entries) {
      switch (e.key) {
        case 'value':
          out.push({ ...rename(e, '$value'), value: reshape(e.value, unclear ? written : convertLegacyValue(dtcgType ?? typeName, rawValue, note, bare), depth + 1, style, inline) });
          break;
        case 'type':
          out.push({ ...rename(e, '$type'), value: reshape(e.value, dtcgType ?? typeName, depth + 1, style) });
          typeWritten = true;
          break;
        case 'description':
          out.push(rename(e, '$description'));
          break;
        case 'comment':
          if (hasDescription) extras.comment = toJS(e.value);
          else out.push(rename(e, '$description'));
          break;
        default:
          if (e.key.startsWith('$') || (unclear && e.key === 'unit')) out.push(e);
          else extras[e.key] = toJS(e.value);
      }
    }
    let obj = withEntries(node, out);
    if (!typeWritten && dtcgType) obj = setChild(obj, '$type', dtcgType, depth, style);
    if (Object.keys(extras).length) obj = mergeExtension(obj, extras, depth, style);
    return obj;
  };

  const group = (node: JObject, keyPath: string[], depth: number): JObject => ({
    ...node,
    entries: node.entries.map((e) => {
      if (e.key.startsWith('$')) return e;
      if (e.key === 'description' && e.value.kind === 'string') return rename(e, '$description');
      if (e.key === 'type' && e.value.kind === 'string' && LEGACY_TO_DTCG[e.value.value]) {
        return { ...rename(e, '$type'), value: reshape(e.value, LEGACY_TO_DTCG[e.value.value], depth + 1, style) };
      }
      if (e.value.kind !== 'object') return e;
      const path = [...keyPath, e.key];
      return { ...e, value: isLegacyToken(e.value) ? token(e.value, path, depth + 1) : group(e.value, path, depth + 1) };
    }),
  });

  if (doc.root.kind !== 'object') return { doc, notes };
  return { doc: { ...doc, root: group(doc.root, [], 0) }, notes };
}

// ---------------------------------------------------------------------------
// DTCG → legacy

/**
 * Write a DTCG document back in a legacy format. Group `$type`s are pushed
 * down onto tokens (legacy formats have no inheritance), original legacy
 * types and extra properties are restored from the conversion extension.
 */
export function dtcgToLegacy(doc: JDoc, kind: LegacyKind, valueSuffix = kind === 'style-dictionary'): { doc: JDoc; notes: string[] } {
  const notes: string[] = [];
  const style = doc.style;
  const descKey = kind === 'style-dictionary' ? 'comment' : 'description';

  const token = (node: JObject, keyPath: string[], depth: number, inherited: string | undefined): JObject => {
    const ownType = entry(node, '$type')?.value;
    const dtcgType = ownType?.kind === 'string' ? ownType.value : inherited;
    const extNode = entry(node, '$extensions')?.value;
    const ext = extNode?.kind === 'object' ? (toJS(extNode) as Record<string, unknown>) : undefined;
    const legacy = (ext?.[LEGACY_EXT] ?? ext?.[LEGACY_EXT_OLD] ?? {}) as Record<string, unknown>;
    const legacyType = typeof legacy.type === 'string' ? legacy.type : dtcgType;
    const value = toJS(entry(node, '$value')!.value);
    if (value && typeof value === 'object' && '$ref' in value) notes.push(`${keyPath.join('.')}: “$ref” pointers have no legacy equivalent and were kept as is.`);
    const inline = isInline(node);
    const size = value as { value?: unknown; unit?: unknown } | null;
    const unitBeside = typeof legacy.unit === 'string' && SIZED.has(dtcgType ?? '') && size && typeof size === 'object' && typeof size.value === 'number' && typeof size.unit === 'string' ? size.unit : undefined;

    const out: JEntry[] = [];
    for (const e of node.entries) {
      if (e.key === '$value') {
        const extras = legacy[VALUE_EXTRAS];
        // A token that keeps its unit in a property of its own gets the number back, and the unit there.
        const base = unitBeside !== undefined ? (value as { value: number }).value : toLegacyValue(dtcgType, value);
        // Typography properties DTCG has no place for (textCase…) go back into the value.
        const legacyValue = extras && typeof extras === 'object' && base && typeof base === 'object' && !Array.isArray(base) ? { ...base, ...extras } : base;
        // References as the file wrote them: Style Dictionary v3's "{color.blue.value}" only where the file used it.
        const written = valueSuffix ? addValueSuffix(legacyValue) : legacyValue;
        out.push({ ...rename(e, 'value'), value: reshape(e.value, written, depth + 1, style, inline) });
      } else if (e.key === '$type') {
        out.push({ ...rename(e, 'type'), value: reshape(e.value, legacyType, depth + 1, style) });
      } else if (e.key === '$description') {
        out.push(rename(e, descKey));
      } else if (e.key === '$extensions') {
        const { [LEGACY_EXT]: _legacy, [LEGACY_EXT_OLD]: _old, ...others } = ext ?? {};
        if (Object.keys(others).length) out.push({ ...e, value: reshape(e.value, others, depth + 1, style) });
      } else {
        out.push(e);
      }
    }
    let obj = withEntries(node, out);
    if (!entry(obj, 'type') && legacyType) obj = setChild(obj, 'type', legacyType, depth, style);
    for (const [k, v] of Object.entries(legacy)) if (k !== 'type' && k !== VALUE_EXTRAS && !entry(obj, k)) obj = setChild(obj, k, k === 'unit' && unitBeside !== undefined ? unitBeside : v, depth, style);
    if (!DTCG.has(dtcgType ?? '') && dtcgType && !legacy.type) notes.push(`${keyPath.join('.')}: type “${dtcgType}” was written as is.`);
    return obj;
  };

  const group = (node: JObject, keyPath: string[], depth: number, inherited: string | undefined): JObject => {
    const own = entry(node, '$type')?.value;
    const type = own?.kind === 'string' ? own.value : inherited;
    const entries: JEntry[] = [];
    for (const e of node.entries) {
      if (e.key === '$type') continue;
      if (e.key === '$description' && keyPath.length > 0) {
        entries.push(rename(e, 'description'));
        continue;
      }
      if (e.key === '$root' && e.value.kind === 'object') {
        notes.push(`${[...keyPath, '$root'].join('.')}: “$root” tokens have no legacy equivalent and were written as a token named “$root”.`);
      }
      if (e.value.kind === 'object' && (!e.key.startsWith('$') || e.key === '$root')) {
        const path = [...keyPath, e.key];
        entries.push({ ...e, value: entry(e.value, '$value') ? token(e.value, path, depth + 1, type) : group(e.value, path, depth + 1, type) });
        continue;
      }
      entries.push(e);
    }
    return withEntries(node, entries);
  };

  if (doc.root.kind !== 'object') return { doc, notes };
  return { doc: { ...doc, root: group(doc.root, [], 0, undefined) }, notes };
}
