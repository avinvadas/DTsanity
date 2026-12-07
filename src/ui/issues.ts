import { RULE_TITLE } from '../model/rules';
import type { Category, Issue, Severity } from '../model/types';
import { noFixNote, remedyOf } from '../policy/rules';
import { tierNames, tierTitle } from '../model/tiers';
import { allModels, applyFixes, store, type AppState } from '../state/app';
import { displayGamut, paintAll } from './canvas';
import { colorTable, contrastFindings, siblingFindings, visionFindings, type ColorFinding } from './color-issues';
import { fixButton, fixedIssues, hasApplied, issueKey } from './fix-button';
import type { PairRow, SiblingRow } from '../state/pairs';
import { collapsible, expand, setAll } from './collapsible';
import { h, icon, masked, plural, severityIcon, soft, viewHead, type Child } from './dom';
import { issuesScope, pairsScope, promptButton } from './prompt-link';
import { findingCards, findings, findingTotal, fixableText, issuesOf, type FindingKind, type Findings } from './findings';
import { fixPreview, issueData, issueDetail, issueHead } from './issue';
import { specLinkFor } from './spec-link';
import { viewControls } from './loader';
import { CATEGORY_LABEL } from './blocked';
import { goTo } from './nav';
import { CATEGORY_TIP, SEVERITY_TIP, TIP } from './tips';

const isTier = (i: Issue) => i.code.startsWith('tier-');
/** Where each pair tier's findings are worked on. */
const TIER_VIEW = { semantic: 'semantic', component: 'components' } as const;
/** A tier's name as the files write it, as in the menu. */
const tierLabel = (t: 'semantic' | 'component') => tierTitle(store.get().model, t);

const SEVERITIES: Severity[] = ['error', 'warning', 'info'];
const SEVERITY_LABEL: Record<Severity, string> = { error: 'Error', warning: 'Warning', info: 'Info' };
/** The most severe of some tones; undefined for none. */
const worstOf = (tones: readonly (Severity | undefined)[]): Severity | undefined => SEVERITIES.find((s) => tones.includes(s));
/** A section's worst severity, shown while it is closed (the list says it once open). */
const sevMark = (sev: Severity) => h('span', { class: `sev group-sev ${sev}`, role: 'img', 'aria-label': `Worst: ${SEVERITY_LABEL[sev]}`, 'data-tip': SEVERITY_TIP[sev] }, severityIcon(sev));
/** The most severe of some issues. */
const worst = (issues: readonly Issue[]): Severity => SEVERITIES.find((s) => issues.some((i) => i.severity === s)) ?? 'info';
/** In place of the severity, on an issue (or a whole line of them) fixed here. */
const fixedMark = () => h('span', { class: 'sev fixed', role: 'img', 'aria-label': 'Fixed', 'data-tip': 'Fixed here. Undo takes it back.' }, icon('check'));
const CATEGORIES: Category[] = ['format', 'structure', 'references', 'types', 'values', 'metadata'];


export class TTIssues extends HTMLElement {
  private unsubs: (() => void)[] = [];
  private reload = viewControls();

  // Painted once they have a size: on render, and when the view or a group opens.
  private resize = new ResizeObserver(() => paintAll(this));

  connectedCallback() {
    this.resize.observe(this);
    this.unsubs.push(
      store.select(
        (s) => s,
        (v) => this.render(v),
        // The finding cards also count contrast and color blindness, which follow the settings and re-aliased pairs.
        (a, b) => a.model === b.model && a.themeModels === b.themeModels && a.activeTheme === b.activeTheme && a.settings === b.settings && a.pairEdits === b.pairEdits,
      ),
      this.reload.unsub,
    );
  }

  disconnectedCallback() {
    this.resize.disconnect();
    this.unsubs.forEach((u) => u());
    this.unsubs = [];
  }

  /** Issues fixed here and gone from the fresh check, shown in place, marked fixed; each with the key of the button that fixed it. */
  private fixed = new Map<Issue, string>();
  private live = (issues: readonly Issue[]) => issues.filter((i) => !this.fixed.has(i));

  /**
   * The button that applies a list's fixes: on a section, a category or a
   * check's line. Once clicked it stays, saying how many were applied.
   * `single` shows it for one fix too (a check's line); otherwise from two.
   */
  private fixGroup(key: string, issues: readonly Issue[], what: string, single = false) {
    const open = this.live(issues).filter((i) => i.fix);
    const fixes = open.map((i) => i.fix!);
    if (fixes.length < (single ? 1 : 2) && !hasApplied(key)) return null;
    return fixButton(key, {
      fixes,
      issues: open,
      label: fixes.length === 1 ? 'Apply fix' : `Apply ${fixes.length} fixes`,
      class: 'small fix-all',
      tip: fixes.length === 1 ? TIP.fix : TIP.fixAll,
      wrench: 'end',
      // At the end of a section's or a check's head: Undo leads it.
      undo: 'before',
      apply: (fx) => applyFixes(fx, fx.length === 1 ? undefined : `Fix ${fx.length} ${what} issues`),
    });
  }

  /** The page has one section per card, in the cards' order, named and counted as they are; each card opens its own and scrolls to it. Info notes follow, uncounted. */
  private go(kind: FindingKind) {
    const target = this.querySelector<HTMLDetailsElement>(`#issues-${kind}`);
    if (!target) return;
    expand(target);
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    (target.querySelector('h3') as HTMLElement | null)?.focus({ preventScroll: true });
  }

  /**
   * A section of this page, collapsible like the tier views' sections: its
   * heading (with a count, its worst severity while closed, and any
   * actions), then its list, or a line saying it passes. Closed until
   * opened (by its heading or its card), except Format, which starts open.
   */
  private group(id: string, title: string, tip: string | undefined, n: number, actions: (Node | null)[], list: HTMLElement | null, clear: string, sev?: Severity, open = false) {
    return collapsible({
      key: `issues:${id}`,
      open,
      variant: 'row',
      class: 'issue-group',
      attrs: { id },
      summary: [
        h('h3', { tabindex: '-1', 'data-tip': tip }, title, n ? h('span', { class: 'n', 'data-tip': TIP.groupCount }, String(n)) : null, sev && n ? sevMark(sev) : null),
        h('span', { class: 'group-actions' }, actions),
      ],
      content: list ?? h('p', { class: 'empty' }, clear),
    });
  }

  /** A category inside Format, collapsed until opened: its summary carries the worst severity, the count and any fixes. */
  private subgroup(id: string, title: Child, actions: Node | null, list: Child | (() => Child)) {
    return collapsible({ key: `issues:${id}`, open: false, class: 'issue-subgroup', attrs: { id }, summary: [title, h('span', { class: 'group-actions' }, actions)], content: list });
  }

  /**
   * A category's issues, one collapsed line per check: its worst severity, its
   * name, how many, and its fixes when it has any. Opening a line shows its list.
   */
  private byRule(category: string, issues: Issue[], where: (i: Issue) => string) {
    const rules = new Map<string, Issue[]>();
    for (const i of issues) rules.set(i.code, [...(rules.get(i.code) ?? []), i]);
    return h(
      'div',
      { class: 'issue-rules' },
      [...rules].map(([code, list]) => {
        const open = this.live(list);
        const sev = worst(open);
        return collapsible({
          key: `issues:${category}:${code}`,
          open: false,
          class: 'issue-rule',
          summary: [
            open.length ? h('span', { class: `sev ${sev}`, role: 'img', 'aria-label': SEVERITY_LABEL[sev], 'data-tip': SEVERITY_TIP[sev] }, severityIcon(sev)) : fixedMark(),
            h('span', { class: 'rule-title' }, RULE_TITLE[code] ?? code),
            open.length ? h('span', { class: 'n', 'data-tip': TIP.groupCount }, String(open.length)) : null,
            specLinkFor(code),
            h('span', { class: 'group-actions' }, this.fixGroup(`issues:rule:${category}:${code}`, list, (RULE_TITLE[code] ?? code).toLowerCase(), true)),
          ],
          // Format problems that repeat are said once with every place; a reference problem stays one per token, as each needs its own fix.
          content: () => this.clusters(list, where, false, category !== 'references'),
        });
      }),
    );
  }

  /** Links to the tier views where these pairs are worked on, one per tier they're in. */
  private tierLinks(tiers: ('semantic' | 'component')[], vision = false) {
    return [...new Set(tiers)].map((t) =>
      h(
        'a',
        {
          class: 'group-link',
          href: `#${TIER_VIEW[t]}`,
          onclick: (e: Event) => {
            e.preventDefault();
            goTo(TIER_VIEW[t]);
            if (vision) requestAnimationFrame(() => document.querySelector(`.view[data-view="${TIER_VIEW[t]}"] .vision`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
          },
        },
        masked(h('span', null, `View ${tierNames(store.get().model)[t] ? tierLabel(t) : tierLabel(t).toLowerCase()}`)),
      ),
    );
  }

  /** Contrast and color blindness: the failing pairs, each in one row, with links to the tier views that edit them. */
  private pairGroups(f: Findings, themes: string[], min: number) {
    const pairWhere = (r: PairRow) => (r.component ? `${tierLabel(r.tier)} · ${r.component}` : tierLabel(r.tier));
    const groupWhere = (g: SiblingRow) => (g.component ? `${tierLabel(g.tier)} · ${g.component}` : tierLabel(g.tier));
    const models = allModels(store.get());
    const byWorst = (a: ColorFinding, b: ColorFinding) => SEVERITIES.indexOf(a.sev) - SEVERITIES.indexOf(b.sev) || b.ids.size - a.ids.size;
    const contrast = contrastFindings(f.contrast, models, themes, pairWhere).sort(byWorst).map((x) => this.colorRow(x, 'pair'));
    const vision = [
      ...visionFindings(f.vision, models, themes, pairWhere).sort(byWorst).map((x) => this.colorRow(x, 'pair')),
      ...siblingFindings(f.groups, models, themes, min, groupWhere).sort(byWorst).map((x) => this.colorRow(x, 'group')),
    ];
    return [
      this.group(
        'issues-contrast',
        'Color contrast',
        undefined,
        f.contrast.length,
        [...this.tierLinks(f.contrast.map((r) => r.tier)), f.contrast.length ? promptButton(pairsScope(f.contrast)) : null],
        f.contrast.length ? h('div', null, h('p', { class: 'group-note' }, noFixNote('contrast-text')), masked(h('ul', { class: 'issue-list' }, contrast))) : null,
        'Every pair passes.',
        worstOf(f.contrast.map((r) => r.tone)),
      ),
      this.group(
        'issues-vision',
        'Color-blind accessibility',
        undefined,
        f.vision.length + f.groups.length,
        [...this.tierLinks([...f.vision.map((r) => r.tier), ...f.groups.map((g) => g.tier)], true), f.vision.length + f.groups.length ? promptButton(pairsScope(f.vision, f.groups)) : null],
        vision.length ? h('div', null, h('p', { class: 'group-note' }, noFixNote(f.vision.length ? 'cvd-pair' : 'cvd-siblings')), masked(h('ul', { class: 'issue-list' }, vision))) : null,
        'Pairs and status colors stay apart.',
        worstOf([...f.vision.map((r) => r.cvdTone), ...f.groups.map((g) => g.tone ?? 'warning')]),
      ),
    ];
  }

  /** A color finding: what fails and where, then its colors and the tokens using each. */
  private colorRow(f: ColorFinding, unit: 'pair' | 'group') {
    const n = f.ids.size;
    return h(
      'li',
      { class: `issue color-issue ${f.sev}`, 'data-severity': f.sev },
      h('span', { class: `sev ${f.sev}`, role: 'img', 'aria-label': SEVERITY_LABEL[f.sev], 'data-tip': SEVERITY_TIP[f.sev] }, severityIcon(f.sev)),
      h(
        'div',
        { class: 'body' },
        h(
          'span',
          { class: 'issue-head' },
          h('strong', { class: 'issue-title' }, f.title),
          h('span', { class: 'n' }, plural(n, unit)),
          f.themes.size ? h('span', { class: 'theme-tag', 'data-tip': TIP.themeTag }, `${[...f.themes].join(', ')}`) : null,
        ),
        h('p', { class: 'issue-detail' }, f.detail),
      ),
      h('span', { class: 'where' }, [...f.where].join(', ')),
      // Under the message and the place, across the row's full width.
      colorTable(f, displayGamut(store.get().settings.gamut)),
    );
  }

  private render(v: AppState) {
    // Every theme's issues, as the cards, the sidebar and the findings report count them; an issue in only some themes is tagged with them.
    const current = issuesOf(v);
    // Issues fixed from this page stay where they were, marked fixed, until undone or the page is left.
    this.fixed = fixedIssues('issues:', current);
    const all = [...current, ...this.fixed.keys()];
    // All loaded files: a theme's model only knows its own, and the all-themes view merges several.
    const names = new Map(store.get().files.map((f) => [f.id, f.name]));
    const where = (i: Issue) => {
      const name = i.fileId ? names.get(i.fileId) : undefined;
      if (!name) return '';
      return i.pos ? `${name}:${i.pos.line}:${i.pos.col}` : name;
    };

    // Format issues by category, as subsections of Format; tier issues get their own section, like the Tiers card.
    const groups = CATEGORIES.map((c) => ({
      category: c,
      issues: all
        .filter((i) => i.category === c && !isTier(i) && i.severity !== 'info')
        .sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) || (a.pos?.offset ?? 0) - (b.pos?.offset ?? 0)),
    })).filter((g) => g.issues.length > 0);
    const formatCount = groups.reduce((n, g) => n + this.live(g.issues).length, 0);
    const tierIssues = all.filter((i) => isTier(i) && i.severity !== 'info').sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity));
    // Notes, not problems: kept apart at the end, so each section above counts what its card counts.
    const infoIssues = all.filter((i) => i.severity === 'info').sort((a, b) => CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category) || (a.pos?.offset ?? 0) - (b.pos?.offset ?? 0));
    const f = findings(v);
    const themes = v.themeModels.map((m) => m.theme.name);

    this.replaceChildren(
      // The count is in the page's title, “Issues found (N)”: “Issues” over a count said it twice.
      viewHead(findingTotal(f) ? `Issues found (${findingTotal(f)})` : 'No issues found', {
        // What can be fixed here. The cards below give the counts; the report is Copy all as prompt, top right.
        summary: [findingTotal(f) ? h('span', null, fixableText(f.withFix, findingTotal(f)).text) : null],
        actions: this.reload.el,
      }),
      findingCards(f, (k) => this.go(k), () => '#issues', true, false, false),
      h(
        'div',
        { class: 'toolbar issue-tools' },
        h('button', { type: 'button', class: 'ghost small', onclick: () => setAll(this, true) }, 'Expand all'),
        h('button', { type: 'button', class: 'ghost small', onclick: () => setAll(this, false) }, 'Collapse all'),
      ),
      h(
        'div',
        { class: 'issue-groups' },
        this.group(
          'issues-format',
          'DTCG format',
          undefined,
          formatCount,
          // Each category applies its own fixes; one button up here would repeat them.
          [],
          groups.length
            ? h(
                'div',
                { class: 'issue-subgroups' },
                groups.map(({ category, issues }) => {
                  const open = this.live(issues);
                  const sev = worst(open);
                  return this.subgroup(
                    // Its own id: the “format” category would otherwise share the Format section's.
                    `issues-cat-${category}`,
                    h(
                      'h5',
                      { 'data-tip': CATEGORY_TIP[category] },
                      CATEGORY_LABEL[category],
                      open.length ? h('span', { class: 'n', 'data-tip': TIP.groupCount }, String(open.length)) : null,
                      open.length ? sevMark(sev) : fixedMark(),
                    ),
                    this.fixGroup(`issues:cat:${category}`, issues, CATEGORY_LABEL[category].toLowerCase()),
                    () => this.byRule(category, issues, where),
                  );
                }),
              )
            : null,
          v.model.files.length ? 'The code follows the DTCG format.' : '',
          formatCount ? worst(this.live(groups.flatMap((g) => g.issues))) : undefined,
          // Format starts open, showing its sections, each closed until clicked.
          true,
        ),
        this.group(
          'issues-tiers',
          'Tier references',
          undefined,
          this.live(tierIssues).length,
          [this.fixGroup('issues:tiers', tierIssues, 'tier')],
          tierIssues.length ? this.clusters(tierIssues, where) : null,
          'Each tier points the right way.',
          this.live(tierIssues).length ? worst(this.live(tierIssues)) : undefined,
        ),
        ...this.pairGroups(f, themes, v.settings.cvdDistance),
        infoIssues.length
          ? this.group(
              'issues-info',
              'Info',
              SEVERITY_TIP.info,
              this.live(infoIssues).length,
              [this.fixGroup('issues:info', infoIssues, 'info')],
              h(
                'div',
                null,
                h('p', { class: 'group-note' }, 'Notes, not issues: they are not counted above, and nothing needs to change.'),
                this.clusters(infoIssues, where, true),
              ),
              '',
              'info',
            )
          : null,
      ),
    );
    requestAnimationFrame(() => paintAll(this));
  }

  /**
   * A list of issues in two clusters: the ones DTsanity fixes in one click,
   * then the ones that need a change from the user (in the file, with a tool
   * here, or through the findings report). A cluster with nothing in it is left out.
   */
  private clusters(issues: Issue[], where: (i: Issue) => string, notes = false, merge = false) {
    const fixable = issues.filter((i) => i.fix);
    const manual = issues.filter((i) => !i.fix);
    // Counted by what they are about: tokens, or issues when some are about a whole file.
    const counted = (all: Issue[], one: string, many: string) => {
      const items = this.live(all);
      if (!items.length) return 'All fixed';
      const tokens = items.every((i) => i.target);
      const n = tokens ? new Set(items.map((i) => i.target)).size : items.length;
      return `${plural(n, tokens ? 'token' : 'issue')} ${n === 1 ? one : many}`;
    };
    const cluster = (kind: 'fixable' | 'manual', title: string, tip: string, items: Issue[], action?: Node) =>
      items.length
        ? h(
            'div',
            { class: `fix-cluster ${kind}` },
            h('h6', { class: 'cluster-head', 'data-tip': tip }, kind === 'fixable' ? icon('check') : null, h('span', { class: 'cluster-title' }, title), action ?? null),
            masked(h('ul', { class: 'issue-list' }, merge ? this.merged(items, where) : items.map((i) => this.row(i, where(i))))),
          )
        : null;
    return h(
      'div',
      { class: 'fix-clusters' },
      cluster('fixable', counted(fixable, 'can be fixed here', 'can be fixed here'), TIP.clusterFixable, fixable),
      // Info notes ask for no change, so their second cluster only says DTsanity won't make one.
      notes
        ? cluster('manual', counted(manual, 'has no fix here', 'have no fix here'), TIP.clusterManual, manual, promptButton(issuesScope(manual)))
        : cluster('manual', counted(manual, 'needs your change', 'need your change'), TIP.clusterManual, manual, promptButton(issuesScope(manual))),
    );
  }


  /**
   * Issues with the same message, one entry each set: the message once, then
   * every token and place it applies to, and one button for all their fixes.
   */
  private merged(items: Issue[], where: (i: Issue) => string) {
    const sets = new Map<string, Issue[]>();
    for (const i of items) sets.set(`${i.severity}|${i.message}`, [...(sets.get(`${i.severity}|${i.message}`) ?? []), i]);
    return [...sets.values()].map((set) => {
      if (set.length === 1) return this.row(set[0]!, where(set[0]!));
      const first = set[0]!;
      const open = this.live(set).filter((i) => i.fix);
      const allFixed = !this.live(set).length;
      const key = `issues:merged:${first.code}:${first.message}`;
      // Each place's change, now → after; said once beside the button when it is the same everywhere.
      const shown = (i: Issue) => (i.fix?.preview ? `${i.fix.preview.before}\u0000${i.fix.preview.after}` : '');
      const same = set.every((i) => shown(i) === shown(first));
      // With one change for all, each place shows its token's value as it is now.
      const tokens = store.get().model.tokens;
      const now = (i: Issue) => {
        const t = same && first.fix?.preview && i.target ? tokens.get(i.target) : undefined;
        if (!t || t.rawValue === undefined) return null;
        const text = typeof t.rawValue === 'string' ? t.rawValue : JSON.stringify(t.rawValue);
        return h('code', { class: 'place-value', 'data-tip': TIP.fixBefore }, text.length > 60 ? `${text.slice(0, 57)}…` : soft(text));
      };
      return h(
        'li',
        { class: `issue merged ${first.severity}${allFixed ? ' fixed' : ''}`, 'data-rule': first.code, 'data-severity': first.severity },
        allFixed ? fixedMark() : h('span', { class: `sev ${first.severity}`, role: 'img', 'aria-label': SEVERITY_LABEL[first.severity], 'data-tip': SEVERITY_TIP[first.severity] }, severityIcon(first.severity)),
        h(
          'div',
          { class: 'body' },
          h('span', { class: 'issue-head' }, h('strong', { class: 'issue-title', title: first.code }, RULE_TITLE[first.code] ?? first.code), h('span', { class: 'n' }, `${set.length} places`)),
          issueDetail(first),
          same && first.fix?.preview ? h('p', { class: 'merged-change' }, fixPreview(first.fix)) : null,
          h('ul', { class: 'issue-places' }, set.map((i) => h('li', { 'data-target': i.target, 'data-where': where(i) || undefined }, i.target ? h('code', null, soft(i.target)) : null, same ? now(i) : fixPreview(i.fix), h('code', { class: 'where' }, soft(where(i)))))),
          open.length || hasApplied(key)
            ? h(
                'div',
                { class: 'fix' },
                fixButton(key, {
                  fixes: open.map((i) => i.fix!),
                  issues: open,
                  label: open.length === set.length ? `Apply ${open.length} fixes` : `Apply ${open.length} of ${set.length} fixes`,
                  class: 'fix-btn',
                  tip: TIP.fixAll,
                  apply: (fx) => applyFixes(fx, `Fix ${fx.length} issues`),
                }),
              )
            : null,
        ),
      );
    });
  }

  private row(i: Issue, where: string) {
    const fix = i.fix;
    // Fixed here: kept in place, with the button that fixed it (now saying so), or a note when a list's button did.
    const by = this.fixed.get(i);
    const key = by ?? `issues:row:${issueKey(i)}`;
    return h(
      'li',
      { class: `issue ${i.severity}${by ? ' fixed' : ''}`, ...issueData(i, where) },
      by ? fixedMark() : h('span', { class: `sev ${i.severity}`, role: 'img', 'aria-label': SEVERITY_LABEL[i.severity], 'data-tip': SEVERITY_TIP[i.severity] }, severityIcon(i.severity)),
      h(
        'div',
        { class: 'body' },
        issueHead(i, i.themes ? h('span', { class: 'theme-tag', 'data-tip': TIP.themeTag }, `${i.themes.join(', ')} only`) : null),
        // A finding about a whole file names the file above its message.
        !i.target && where ? h('p', { class: 'issue-file' }, soft(where)) : null,
        issueDetail(i),
        by && !by.startsWith('issues:row:')
          ? h('p', { class: 'fixed-note' }, 'Fixed')
          : fix
          ? h(
              'div',
              { class: 'fix' },
              fixButton(key, { fixes: by ? [] : [fix], issues: [i], label: fix.label, class: 'fix-btn', tip: TIP.fix, apply: (fx) => applyFixes(fx) }),
              fixPreview(fix),
            )
          : remedyOf(i.code) === 'guided'
            ? h('p', { class: 'no-fix' }, noFixNote(i.code))
            : null,
      ),
      // A whole-file finding already names its file above its message.
      i.target || !where ? h('code', { class: 'where', 'data-tip': where ? TIP.where : undefined }, soft(where)) : null,
    );
  }
}
