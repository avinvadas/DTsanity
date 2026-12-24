import { tierNames, type Tier } from '../model/tiers';
import type { Fix, Issue, Model } from '../model/types';
import { formatPart, MIN_PX, orderStyles, partCandidates, PARTS, pointPart, rangeNotes, sizePx, styleCss, typeStyle, typographyIdsIn, type PartKey, type RangeNote, type StylePart, type TypeStyle } from '../semantic/typography';
import { allModels, applyFixes, store } from '../state/app';
import { editWithToast } from './toasts';
import { appliedKeys, editUndo, fixButton, fixedIssues, issueKey, trackEdit } from './fix-button';
import { withPolicy } from '../policy/rules';
import { disclosure, isOpen } from './collapsible';
import { h, icon, masked, plural, severityIcon } from './dom';
import { promptButton } from './prompt-link';
import { TIP } from './tips';
import { tokenField, type FieldStatus } from './token-field';

const SAMPLE = 'The quick brown fox jumps over the lazy dog';

/** The control to focus again after the pick that re-rendered the view. */
let refocus: string | undefined;
/** The mode (theme name) the scale shows, by tier. */
const shownMode = new Map<Tier, string>();

const sig = (p: StylePart | undefined) => (p ? (p.ref ? `ref:${p.ref}` : p.literal !== undefined ? `lit:${JSON.stringify(p.literal)}` : 'none') : 'absent');

interface Entry {
  id: string;
  /** The style in each theme, undefined where it is missing. */
  styles: (TypeStyle | undefined)[];
  issues: Issue[];
  /** Alerts on the tokens its parts reference, by part: a part is only as sound as its token. */
  refs: Map<PartKey, Issue[]>;
}

/**
 * Every typography style of a tier as one scale, by hierarchy (display,
 * headings, titles, body, labels, captions; see orderStyles), each line
 * set in its own style. When the styles resolve differently between modes
 * (desktop, mobile…), a switch picks the mode the scale shows. Edit opens a
 * style's parts: the token each one references can be changed to another
 * token of its type. Alerts cover single styles (format, own values) and
 * the range (styles that look the same, sizes too close, text too small).
 * `only`: the tokens that changed, when nothing else is to be shown.
 */
export function typographySection(tier: Tier, onlyIssues: boolean, issues: readonly Issue[], only?: ReadonlyMap<string, unknown>): HTMLElement | null {
  const s = store.get();
  const models = allModels(s);
  const names = s.themeModels.length ? s.themeModels.map((m) => m.theme.name) : [null];
  const ids = typographyIdsIn(models, tier);
  if (!ids.length) return null;
  const byId = new Map<string, Issue[]>();
  for (const i of issues) {
    if (!i.target) continue;
    const list = byId.get(i.target) ?? [];
    // A style written in several files (light and dark) has the same issue in each: list it once, fixing all of them.
    const twin = list.findIndex((x) => x.code === i.code && x.message === i.message);
    if (twin < 0) byId.set(i.target, [...list, i]);
    else list[twin] = mergeFix(list[twin]!, i);
  }
  // The alerts of every token, once each, for the parts that reference them.
  const onToken = new Map<string, Issue[]>();
  for (const i of issues) {
    if (!i.target || i.severity === 'info') continue;
    const list = onToken.get(i.target) ?? [];
    if (!list.some((x) => x.code === i.code && x.message === i.message)) onToken.set(i.target, [...list, i]);
  }
  const refsOf = (styles: (TypeStyle | undefined)[]) => {
    const refs = new Map<PartKey, Issue[]>();
    for (const st of styles) for (const p of st?.parts ?? []) for (const i of (p.ref && onToken.get(p.ref)) || []) if (!refs.get(p.key)?.includes(i)) refs.set(p.key, [...(refs.get(p.key) ?? []), i]);
    return refs;
  };
  const entries: Entry[] = ids.map((id) => {
    const styles = models.map((m) => (m.tokens.get(id) ? typeStyle(m.tokens.get(id)!, m) : undefined));
    return { id, styles, issues: byId.get(id) ?? [], refs: refsOf(styles) };
  });
  const refAlerts = (e: Entry) => [...e.refs.values()].flat();

  // Modes worth switching between: themes that have styles of this tier, when some style resolves differently in them.
  const having = models.flatMap((_, i) => (entries.some((e) => e.styles[i]) ? [i] : []));
  const differs = having.length > 1 && entries.some((e) => new Set(having.map((i) => JSON.stringify(e.styles[i]?.value ?? null))).size > 1);
  const modes = differs ? having.map((i) => ({ name: names[i] ?? `Theme ${i + 1}`, i })) : [];
  const host = h('section', { class: 'type-styles' });

  const draw = () => {
    const pick = modes.find((m) => m.name === shownMode.get(tier)) ?? modes[0];
    const at = pick?.i ?? having[0] ?? 0;
    const shown = entries.flatMap((e) => (e.styles[at] ? [{ e, st: e.styles[at]! }] : []));
    const notes = withPolicy(rangeNotes(shown.map(({ st }) => st)), store.get().settings.policy, (n) => `type-${n.code}`);
    const ownValue = (e: Entry) => tier !== 'base' && e.styles.some((st) => !st?.inherited && st?.parts.some((p) => p.literal !== undefined));
    // The range alerts are placed on the whole list, in hierarchy order; failing only keeps the rows they mark.
    const ordered = orderStyles(shown.map((x) => ({ ...x, id: x.e.id, order: x.st.token.order, px: x.st.value ? (sizePx(x.st.value.fontSize) ?? -1) : -1 })));
    const inNote = new Set(notes.flatMap((n) => n.ids));
    const flagged = (e: Entry) => e.issues.length > 0 || refAlerts(e).length > 0 || ownValue(e) || inNote.has(e.id);
    const rows = ordered.filter((x) => (!onlyIssues || flagged(x.e)) && (!only || only.has(x.e.id)));
    const system = systemMarks(rows, notes);
    const counts = { styles: shown.filter(({ e }) => e.issues.length || refAlerts(e).length || ownValue(e)).length };
    // What the view's head counts for this section: the styles to check and the range alerts, at the worst severity.
    host.dataset.issues = String(counts.styles + system.counts.families + system.counts.groups + system.counts.close + system.counts.small);
    host.dataset.severity = shown.some(({ e }) => [...e.issues, ...refAlerts(e)].some((i) => i.severity === 'alert')) ? 'alert' : 'warning';
    host.replaceChildren(
      h(
        'div',
        { class: 'type-head-row', 'data-slot': 'type-head' },
        h('h3', null, 'Typography'),
        counts.styles ? h('span', { class: 'chip warning', 'data-tip': TIP.typeStyleAlerts }, severityIcon('warning'), `${plural(counts.styles, 'style')} to check`) : null,
        // The range alerts by what they are in the system, as the list below marks them.
        system.counts.families ? h('span', { class: 'chip warning', 'data-tip': TIP.typeRange.same }, severityIcon('warning'), `${plural(system.counts.families, 'family repeats', 'families repeat')} another`) : null,
        system.counts.groups ? h('span', { class: 'chip warning', 'data-tip': TIP.typeRange.same }, severityIcon('warning'), `${plural(system.counts.groups, 'group looks', 'groups look')} the same`) : null,
        system.counts.close ? h('span', { class: 'chip warning', 'data-tip': TIP.typeRange.close }, severityIcon('warning'), `${plural(system.counts.close, 'step')} too small`) : null,
        system.counts.small ? h('span', { class: 'chip warning', 'data-tip': TIP.typeRange.small }, severityIcon('warning'), `${plural(system.counts.small, 'style')} under ${MIN_PX}px`) : null,
        h('span', { class: 'spacer' }),
        // The range alerts have no fix here: their findings report, for every theme.
        notes.length ? promptButton({ typography: true }) : null,
        modes.length
          ? masked(
              h(
                'div',
                { class: 'segmented', role: 'radiogroup', 'aria-label': 'Mode shown', 'data-tip': TIP.typeMode },
                modes.map((m) =>
                  h(
                    'button',
                    {
                      type: 'button',
                      role: 'radio',
                      class: m === pick ? 'on' : '',
                      'aria-checked': String(m === pick),
                      onclick: () => {
                        shownMode.set(tier, m.name);
                        draw();
                      },
                    },
                    m.name,
                  ),
                ),
              ),
            )
          : null,
      ),
      h(
        'p',
        { class: 'meta' },
        `${plural(ids.length, 'typography style')}, by hierarchy from display down to captions, each set in its own style`,
        modes.length ? ` as resolved in ${pick!.name}` : '',
        '. Marked areas are parts of the hierarchy that repeat another or don’t step. Expand a style for its parts: point a part at another token; only the reference changes and ⌘Z undoes it.',
      ),
      rows.length
        ? masked(
            h(
              'div',
              { class: 'type-scale' },
              rows.flatMap(({ e, st }, i) => {
                const starts = system.areas.filter((a) => a.start === i).sort((a, b) => b.end - a.end);
                const kinds = [...new Set(system.areas.filter((a) => a.start <= i && i <= a.end).map((a) => a.kind))];
                const el = row(e, st, at, models, names, system.marks.get(e.id) ?? [], ownValue(e), tier, draw);
                kinds.forEach((k) => el.classList.add('in-area', `area-${k}`));
                // A range alert that covers no stretch still gets the bar, beside its mark on the row.
                if (system.marks.has(e.id)) el.classList.add('in-area');
                if (kinds.length && !system.areas.some((a) => a.start <= i + 1 && i + 1 <= a.end && kinds.includes(a.kind))) el.classList.add('area-end');
                return [...starts.map((a) => h('div', { class: `type-area-label area-${a.kind}`, 'data-tip': TIP.typeRange[a.kind] }, severityIcon('warning'), h('span', null, a.label))), el];
              }),
            ),
          )
        : h('p', { class: 'empty' }, only ? 'No typography style changed.' : 'Every typography style is fine.'),
    );
  };
  draw();
  if (refocus) {
    const key = refocus;
    refocus = undefined;
    requestAnimationFrame(() => [...host.querySelectorAll<HTMLElement>('[data-focus]')].find((el) => el.dataset.focus === key)?.focus());
  }
  return host;
}

interface Area {
  start: number;
  end: number;
  kind: 'same' | 'close' | 'small';
  label: string;
}

/**
 * The range alerts, placed on the list in its hierarchy order. Where they cover a stretch of the
 * hierarchy, they mark it as an area: a family that repeats another family at every size (redundant),
 * or two neighbouring styles whose sizes don't step (stale). What covers no stretch marks its rows.
 */
function systemMarks(rows: readonly { id: string; px: number; st: TypeStyle }[], notes: readonly RangeNote[]) {
  const at = new Map(rows.map((r, i) => [r.id, i]));
  const family = (id: string) => id.split('.').slice(0, -1).join('.') || id;
  const areas: Area[] = [];
  const marks = new Map<string, string[]>();
  const mark = (id: string, text: string) => marks.set(id, [...(marks.get(id) ?? []), text]);
  const px = (id: string) => rows.find((r) => r.id === id)?.px;
  const fmt = (n: number | undefined) => `${Math.round((n ?? 0) * 100) / 100}px`;

  // Redundant families: every style of family B looks the same as a style of one family A, earlier in the hierarchy.
  const same = notes.filter((n) => n.code === 'same').map((n) => [...n.ids].filter((id) => at.has(id)).sort((a, b) => at.get(a)! - at.get(b)!)).filter((ids) => ids.length > 1);
  const repeats = new Map<string, Map<string, number>>(); // family B → family A → styles of B that repeat A
  for (const ids of same) {
    const anchor = family(ids[0]!);
    for (const id of ids.slice(1)) {
      if (family(id) === anchor) continue;
      const m = repeats.get(family(id)) ?? new Map<string, number>();
      m.set(anchor, (m.get(anchor) ?? 0) + 1);
      repeats.set(family(id), m);
    }
  }
  const redundant = new Map<string, string>(); // family B → family A
  for (const [b, by] of repeats) {
    if (by.size !== 1) continue;
    const [a, n] = [...by][0]!;
    const members = rows.map((r, i) => ({ r, i })).filter(({ r }) => family(r.id) === b);
    const own = members.filter(({ r }) => !r.st.aliasOf);
    const contiguous = members.every(({ i }, k) => k === 0 || i === members[k - 1]!.i + 1);
    // A family is two styles or more; one style that matches another is marked on its row.
    if (n === own.length && own.length >= 2 && contiguous) {
      redundant.set(b, a);
      areas.push({ start: members[0]!.i, end: members.at(-1)!.i, kind: 'same', label: `${b} looks the same as ${a} at every one of its ${n} sizes: the family repeats it.` });
    }
  }
  // The rest of the styles that look the same: each group on its rows, without the styles a family area covers.
  const uncovered = (ids: string[]) => ids.slice(1).filter((id) => redundant.get(family(id)) !== family(ids[0]!));
  for (const ids of same) {
    const left = uncovered(ids);
    if (!left.length) continue;
    const group = [ids[0]!, ...left];
    for (const id of group) mark(id, `Looks the same as ${group.filter((x) => x !== id).join(', ')}`);
  }
  // Sizes that don't step: an area when the two styles are neighbours in the hierarchy, else on both rows.
  for (const n of notes.filter((x) => x.code === 'close')) {
    const [a, b] = n.ids as [string, string];
    if (!at.has(a) || !at.has(b)) continue;
    const ratio = `×${((px(a) ?? 1) / (px(b) ?? 1)).toFixed(2)}`;
    if (Math.abs(at.get(a)! - at.get(b)!) === 1)
      areas.push({ start: Math.min(at.get(a)!, at.get(b)!), end: Math.max(at.get(a)!, at.get(b)!), kind: 'close', label: `The step from ${fmt(px(a))} to ${fmt(px(b))} (${ratio}) is too small to read as a level, with the same family and weight.` });
    else {
      mark(a, `Too close in size to ${b} (${ratio})`);
      mark(b, `Too close in size to ${a} (${ratio})`);
    }
  }
  // Text too small: each run of neighbouring styles under the minimum is an area.
  const small = [...new Set(notes.filter((x) => x.code === 'small').flatMap((n) => n.ids))].filter((id) => at.has(id)).map((id) => at.get(id)!).sort((a, b) => a - b);
  for (let k = 0; k < small.length; ) {
    let end = k;
    while (end + 1 < small.length && small[end + 1] === small[end]! + 1) end++;
    const run = small.slice(k, end + 1).map((i) => rows[i]!);
    const sizes = [...new Set(run.map((r) => fmt(r.px)))].join(', ');
    areas.push({ start: small[k]!, end: small[end]!, kind: 'small', label: run.length === 1 ? `${run[0]!.id} is ${sizes}, under ${MIN_PX}px: text this small is hard to read.` : `${run.length} styles at ${sizes}, under ${MIN_PX}px: text this small is hard to read.` });
    k = end + 1;
  }
  const counts = {
    families: areas.filter((a) => a.kind === 'same').length,
    groups: same.filter((ids) => uncovered(ids).length).length,
    close: notes.filter((x) => x.code === 'close').length,
    small: notes.filter((x) => x.code === 'small').length,
  };
  return { areas, marks, counts };
}

/** One issue standing for two identical ones, with both fixes' edits applied together. */
function mergeFix(a: Issue, b: Issue): Issue {
  if (!a.fix || !b.fix || !('edits' in a.fix) || !('edits' in b.fix)) return a;
  return { ...a, fix: { ...a.fix, edits: [...a.fix.edits, ...b.fix.edits] } };
}

/** One line of the scale: the sample in its style, a summary of its values, its alerts, and the edit panel when open. */
function row(e: Entry, st: TypeStyle, at: number, models: Model[], names: (string | null)[], marks: readonly string[], ownValue: boolean, tier: Tier, redraw: () => void) {
  const key = `type|${tier}|${e.id}`;
  const open = isOpen(key, false);
  const v = st.value;
  const sample = v ? h('p', { class: 'type-specimen', title: SAMPLE }, SAMPLE) : h('p', { class: 'muted type-broken', 'data-tip': TIP.typeBroken }, 'A reference in this style doesn’t resolve, so it can’t be shown.');
  if (v) Object.assign(sample.style, styleCss(v));
  // The style's own findings; range alerts are marks on the list, not the style's.
  const own = [...e.issues, ...[...e.refs.values()].flat()];
  const worst = own.some((i) => i.severity === 'alert') ? 'alert' : own.length || ownValue ? 'warning' : null;
  const panelId = `type-edit-${tier}-${e.id}`.replace(/[^\w-]/g, '_');
  const toggle = disclosure({ key, label: e.id, open: false, tip: TIP.typeExpand, onToggle: redraw });
  toggle.setAttribute('aria-controls', panelId);
  return h(
    'article',
    { class: `type-row${open ? ' open' : ''}` },
    h(
      'div',
      { class: 'type-row-main', 'data-slot': `type:${e.id}` },
      h('div', { class: 'type-row-text' }, sample, h('span', { class: 'token-id' }, e.id), marks.map((m) => h('span', { class: 'type-mark' }, severityIcon('warning'), m))),
      h('span', { class: 'type-row-actions' }, worst && !open ? h('span', { class: `type-flag ${worst}`, role: 'img', 'aria-label': worst === 'alert' ? 'Has alerts' : 'Has warnings', 'data-tip': TIP.typeRowAlerts }, severityIcon(worst)) : null, toggle),
    ),
    open
      ? h(
          'div',
          { class: 'type-edit', id: panelId, 'data-slot': `type-edit:${e.id}` },
          h('div', { class: 'type-parts' }, st.aliasOf ? partRows(e.id, undefined, present(e, models, names, at), tier, e.issues) : null, PARTS.map((p) => partRows(e.id, p.key, present(e, models, names, at), tier, e.issues, e.refs.get(p.key) ?? []))), issueList(e, st, ownValue),
        )
      : null,
  );
}

/** The style's issues that aren't about one part; those fixed here stay, marked fixed, with Undo. */
function issueList(e: Entry, st: TypeStyle, ownValue: boolean) {
  const open = e.issues.filter((i) => !namesPart(i));
  const fixed = [...fixedIssues(`type-issue:${e.id}:`, e.issues)];
  if (!open.length && !fixed.length && !ownValue) return null;
  return h(
    'ul',
    { class: 'type-issues' },
    open.map((i) => issueRow(i, e.id)),
    fixed.map(([i, key]) => h('li', { class: 'type-issue fixed' }, icon('check'), h('span', null, i.message), fixButton(key, { fixes: [], label: '', class: 'small fix-all', apply: () => 0 }))),
    ownValue ? ownRow(st) : null,
  );
}

/** The style in every theme it is in, the mode shown first so pickers list values as that mode resolves them. */
function present(e: Entry, models: Model[], names: (string | null)[], at: number) {
  const all = e.styles.flatMap((s, i) => (s ? [{ st: s, model: models[i]!, name: names[i] ?? null }] : []));
  return [...all.filter((p) => p.model === models[at]), ...all.filter((p) => p.model !== models[at])];
}

/** A note on parts written as values of their own, naming them. */
function ownRow(st: TypeStyle) {
  const own = st.parts.filter((p) => p.literal !== undefined).map((p) => PARTS.find((x) => x.key === p.key)!.label.toLowerCase());
  if (!own.length) return null;
  return h('li', { class: 'type-issue warning', 'data-tip': TIP.typeOwnValue }, severityIcon('warning'), h('span', null, `Raw value for ${own.join(', ')}: point ${own.length === 1 ? 'it' : 'them'} at other tokens.`));
}

/** A part's label, its reference picker and resolved value: one row, or one per theme when themes write it differently. */
function partRows(id: string, key: PartKey | undefined, present: { st: TypeStyle; model: Model; name: string | null }[], tier: Tier, issues: readonly Issue[], refIssues: readonly Issue[] = []) {
  const label = key ? PARTS.find((p) => p.key === key)!.label : 'Style';
  const partOf = (st: TypeStyle): StylePart | undefined => (key ? st.parts.find((p) => p.key === key) : { key: 'fontFamily', ref: st.aliasOf, value: undefined });
  const groups = new Map<string, typeof present>();
  for (const p of present) groups.set(sig(partOf(p.st)), [...(groups.get(sig(partOf(p.st))) ?? []), p]);
  return [...groups.values()].map((group) => {
    const part = partOf(group[0]!.st)!;
    const theme = groups.size > 1 ? group.map((g) => g.name).join(', ') : null;
    return [
      h('span', { class: 'label' }, label, theme ? h('small', { class: 'type-theme' }, ` ${theme}`) : null),
      picker(id, key, part, group, label, theme, tier, issues, refIssues.filter((i) => i.target === part.ref)),
    ];
  });
}

/**
 * The alert a part's field shows: the worst issue on the style that names
 * this part (`$value.lineHeight …`), or a warning for a value of its own.
 */
/** Whether an issue's message names a part: `$value.lineHeight …`, or the part quoted (`$value is missing “letterSpacing”`). */
const names = (message: string, key: PartKey) => message.includes(`$value.${key}`) || message.includes(`“${key}”`);

/** Whether an issue is about parts of the style: it is then shown under those parts' fields, which it marks. */
const namesPart = (i: Issue) => i.severity !== 'info' && PARTS.some((p) => names(i.message, p.key));

/** The sentences of an issue's message about one part: one issue can cover several parts, a sentence each. */
const sentencesAbout = (i: Issue, key: PartKey) =>
  i.message
    .split(/(?<=\.)\s+(?=\$value\.)/)
    .filter((x) => names(x, key))
    .join(' ');

function partStatus(issues: readonly Issue[], key: PartKey | undefined, own: boolean, onRef: readonly Issue[] = []): FieldStatus | undefined {
  const named = [...(key ? issues.filter((i) => i.severity !== 'info' && names(i.message, key)) : []), ...onRef];
  if (named.some((i) => i.severity === 'alert')) return 'alert';
  return named.length || own ? 'warning' : undefined;
}

function picker(id: string, key: PartKey | undefined, part: StylePart, group: { st: TypeStyle; model: Model }[], label: string, theme: string | null, tier: Tier, issues: readonly Issue[], onRef: readonly Issue[] = []) {
  const model = group[0]!.model;
  const editable = group.every((g) => g.st.editable);
  const inherited = group.some((g) => g.st.inherited) && key !== undefined;
  const focusKey = `${id}|${key ?? ''}|${theme ?? ''}`;
  const cands = partCandidates(model, id, key);
  const point = (target: string) => {
    const edits = pointPart(
      group.map((g) => g.model),
      id,
      key,
      target,
    );
    if (!edits.length) return;
    refocus = focusKey;
    trackEdit(`type-edit:${focusKey}`, () => editWithToast(`Point ${id}${key ? ` ${key}` : ''} at ${target}${theme ? ` in ${theme}` : ''}`, edits));
  };
  const same = part.literal !== undefined ? cands.flatMap((g) => g.tokens.filter((c) => c.same)) : [];
  const own = part.literal !== undefined && tier !== 'base' && !inherited;
  // A note about the token a part references belongs only where the part references that token (themes can differ).
  const refNamed = (i: Issue) => new RegExp(`\\$value\\.${key} references \\{([^}]+)\\}`).exec(i.message)?.[1];
  const about = key ? issues.filter((i) => namesPart(i) && names(i.message, key) && (refNamed(i) === undefined || refNamed(i) === part.ref)) : [];
  const field = tokenField({
    label: `${label} of ${id}${theme ? ` in ${theme}` : ''}`,
    groups: cands.map((g) => ({ label: g.label, options: g.tokens.map((c) => ({ value: c.id, label: c.id, ...(key ? { meta: `${formatPart(c.value)}${c.same ? ' (same value)' : ''}` } : {}) })) })),
    ...(part.ref ? { value: part.ref } : {}),
    shown: part.ref
      ? { label: key ? `${part.ref} · ${formatPart(part.value)}` : part.ref, group: key && tier === 'semantic' ? (tierNames(store.get().model).base ? `Current · not at ${tierNames(store.get().model).base}` : 'Current') : 'Current' }
      : { label: part.literal !== undefined ? `Raw value · ${formatPart(part.literal)}` : 'Not set' },
    status: partStatus(about, key, own, onRef),
    tip: !editable ? TIP.typeExtended : inherited ? TIP.typeInherited : TIP.typePart,
    disabled: !editable,
    focusKey,
    onPick: point,
  });
  // Pointing at a token of the same value is a fix too: once clicked it stays, with Undo.
  const useKey = `type-use:${focusKey}:`;
  const uses = editable
    ? same.slice(0, 2).map((c) =>
        fixButton(useKey + c.id, {
          fixes: [{ label: `Use ${c.id}` } as Fix],
          label: `Use ${c.id}`,
          class: 'small',
          tip: TIP.typeUseSame,
          wrench: 'none',
          apply: () => (point(c.id), 1),
        }),
      )
    : [];
  // Once applied the raw value is gone, and with it these buttons: keep the one clicked, saying so.
  const usedKeys = new Set(same.slice(0, 2).map((c) => useKey + c.id));
  const used = appliedKeys(useKey)
    .filter((k) => !usedKeys.has(k))
    .map((k) => fixButton(k, { fixes: [], label: '', class: 'small', apply: () => 0 }));
  // Fixes sit beside the field; messages about it sit beneath it.
  // Once clicked, a fix's button stays beside the field, saying it was applied, though its note is gone.
  const fixKey = `type:${focusKey}:`;
  const offered = [...about, ...onRef].filter((i) => i.fix);
  const keys = new Set(offered.map((i) => fixKey + issueKey(i)));
  const fixes = [
    ...appliedKeys(fixKey).filter((k) => !keys.has(k)).map((k) => fixButton(k, { fixes: [], label: '', class: 'small fix-all', apply: () => 0 })),
    ...offered.map((i) => fixButton(fixKey + issueKey(i), { fixes: [i.fix!], issues: [i], label: i.fix!.label, class: 'small fix-all', tip: TIP.fix, wrench: 'end', apply: (fx) => applyFixes(fx) })),
  ];
  return h(
    'span',
    { class: 'type-pick' },
    h('span', { class: 'field-row' }, field, editUndo(`type-edit:${focusKey}`), fixes, uses, used),
    about.map((i) => h('span', { class: `field-note ${i.severity}` }, severityIcon(i.severity), h('span', { class: 'field-note-text' }, sentencesAbout(i, key!)))),
    // The referenced token's own alerts, named, since they are about that token rather than this style.
    onRef.map((i) => h('span', { class: `field-note ${i.severity}` }, severityIcon(i.severity), h('span', { class: 'field-note-text' }, `${part.ref}: ${i.message}`))),
    own ? h('span', { class: 'field-note' }, h('span', { class: 'tag warn', 'data-tip': TIP.typeOwnValue }, 'raw value')) : null,
  );
}

function issueRow(i: Issue, id: string) {
  return h(
    'li',
    { class: `type-issue ${i.severity}` },
    severityIcon(i.severity),
    h('span', null, i.message),
    i.fix ? fixButton(`type-issue:${id}:${issueKey(i)}`, { fixes: [i.fix], issues: [i], label: i.fix.label, class: 'small fix-all', tip: TIP.fix, wrench: 'end', apply: (fx) => applyFixes(fx) }) : null,
  );
}
