import { ALL_THEMES, setActiveTheme, store, type AppState } from '../state/app';
import { pairsOf, siblingFails } from '../state/pairs';
import { palettesOf } from '../state/palettes';
import { download, FIXED_FOLDER, fixedSet, isUnchanged } from '../io/export';
import { fixPrompt } from '../io/prompt';
import { TIER_NEUTRAL, tierTitle } from '../model/tiers';
import { h, icon, masked, severityIcon } from './dom';
import { allClear, findings, findingTones, findingTotal, openLines } from './findings';
import { copiedLabel } from './prompt-link';
import { TIP } from './tips';
import { contrastControl } from './loader';
import { agentLink } from '../state/review';
import { handBackButton, reviewStatus } from './review';

/** Beside “Copy all as prompt”: what makes the copy go further. The page can't see whether DTsanity is installed, so it says so to everyone. */
const installedNote = () => h('p', { class: 'review-status installed-note' }, h('a', { href: '#principles/command-line' }, 'Works best with DTsanity installed'));

/**
 * Sidebar navigation and view switching. One view is shown at a time; the
 * current one is kept in the URL hash (view names only, never token data) so
 * the back button and reloads work.
 */

export type ViewId = 'files' | 'themes' | 'issues' | 'colors' | 'semantic' | 'components' | 'tokens' | 'privacy' | 'policy' | 'principles';

interface ViewDef {
  id: ViewId;
  label: string;
  needsFiles: boolean;
  /** Planned but not built yet: listed, not selectable. */
  soon?: boolean;
  tip: string;
}

// Results first; the views that manage the loaded files come last.
// The tiers run from the top down: component, semantic, then base last. Fixing a pair
// by pointing a token at another one comes before changing a core value every tier relies on.
const VIEWS: ViewDef[] = [
  { id: 'issues', label: 'Issues', needsFiles: true, tip: TIP.navIssues },
  { id: 'components', label: TIER_NEUTRAL.component, needsFiles: true, tip: TIP.navComponents },
  { id: 'semantic', label: TIER_NEUTRAL.semantic, needsFiles: true, tip: TIP.navSemantic },
  { id: 'colors', label: TIER_NEUTRAL.base, needsFiles: true, tip: TIP.navColors },
  { id: 'tokens', label: 'Tokens list', needsFiles: true, tip: TIP.navTokens },
  { id: 'themes', label: 'Themes', needsFiles: true, tip: TIP.navThemes },
  { id: 'files', label: 'Files', needsFiles: false, tip: TIP.navFiles },
];

/** How many views come before the separator: the results, then the file management views. */
const RESULT_VIEWS = 5;

/** Views outside the sidebar: privacy and how DTsanity works (from the footer), and the severity policy (the cog by the appearance switch). */
const isView = (v: string): v is ViewId => VIEWS.some((d) => d.id === v) || v === 'privacy' || v === 'policy' || v === 'principles';

/** Pages shown on their own: the header and footer stay, the sidebar goes. */
const PAGES: readonly ViewId[] = ['principles'];
/** Views that keep where they were opened from, for their back arrow. */
const ASIDE: readonly ViewId[] = ['policy', 'principles'];

function requested(): ViewId {
  // "#principles/pairs" opens a page at a place in it: the view is the part before the slash.
  const id = location.hash.slice(1).split('/')[0]!;
  return isView(id) ? id : 'files';
}

/**
 * Scroll to the place a link names after its page (`#principles/pairs` →
 * `#principles-pairs`), once the page shows. On phones too.
 */
export function scrollToPlace() {
  const [view, place] = location.hash.slice(1).split('/');
  if (!view || !place) return;
  requestAnimationFrame(() =>
    [...document.querySelectorAll<HTMLElement>(`#${CSS.escape(`${view}-${place}`)}`)].find((e) => e.offsetParent)?.scrollIntoView({ block: 'start' }),
  );
}

/** The view that can actually be shown for a request, given what is loaded. */
function resolve(id: ViewId, hasFiles: boolean): ViewId {
  const def = VIEWS.find((d) => d.id === id);
  if (def?.soon) return hasFiles ? resolve('issues', hasFiles) : 'files';
  if (def?.needsFiles && !hasFiles) return 'files';
  return id;
}

export function goTo(id: ViewId) {
  // Switch now rather than on hashchange, so the old view never shows for a frame.
  show(resolve(id, store.get().files.length > 0));
  if (location.hash.slice(1) !== id) location.hash = id;
}

/** Fade a view in, as the results do after the first files load. */
function fadeIn(id: ViewId) {
  const el = document.querySelector<HTMLElement>(`.view[data-view="${id}"]`);
  if (!el) return;
  el.classList.remove('fade-in');
  void el.offsetWidth;
  el.classList.add('fade-in');
  el.addEventListener('animationend', () => el.classList.remove('fade-in'), { once: true });
}

/** Where the policy or a page was opened from: the back arrow (and the policy's cog) return there. */
let previous: ViewId | undefined;

/** The initial state: the loader, or with files loaded the view they open on (Issues), from the top. */
export function goHome() {
  previous = undefined;
  goTo(store.get().files.length ? 'issues' : 'files');
}

/** Back to the view the policy or page was opened from. */
export function goBack() {
  goTo(previous && !ASIDE.includes(previous) ? previous : store.get().files.length ? 'issues' : 'files');
}

/** Open the severity policy, or, when it is open, go back to the view it was opened from. */
export function togglePolicy() {
  if (current !== 'policy') return goTo('policy');
  goBack();
}

function show(id: ViewId) {
  if (id !== current && ASIDE.includes(id) && !ASIDE.includes(current)) previous = current;
  document.body.classList.toggle('page-only', PAGES.includes(id));
  for (const el of document.querySelectorAll<HTMLElement>('[data-only-on]')) el.hidden = !el.dataset.onlyOn!.split(' ').includes(id);
  for (const el of document.querySelectorAll<HTMLElement>('.view[data-view]')) el.hidden = el.dataset.view !== id;
  for (const a of document.querySelectorAll<HTMLElement>('[data-nav], [data-nav-to]')) {
    if (a.dataset.navTo) {
      a.setAttribute('aria-pressed', String(a.dataset.navTo === id));
      continue;
    }
    if (a.dataset.nav === id) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  document.querySelector('.workspace')?.scrollTo?.(0, 0);
  window.scrollTo(0, 0);
  current = id;
}

let current: ViewId = 'files';

/** The themes as options, named as the files name them; Tokens Studio groups (“Color scheme”) as option groups. */
function themeOptions(v: Pick<AppState, 'themes' | 'activeTheme'>): HTMLElement[] {
  // A combined Tokens Studio theme says on hover every theme it is made of.
  const option = (t: AppState['themes'][number]) =>
    h('option', { value: t.id, selected: t.id === v.activeTheme, title: t.combo ? t.combo.map((c) => (c.group ? `${c.group}: ${c.name}` : c.name)).join(' · ') : undefined }, t.name);
  if (!v.themes.some((t) => t.group)) return v.themes.map(option);
  const groups = [...new Set(v.themes.map((t) => t.group ?? ''))];
  return groups.map((g) => (g ? h('optgroup', { label: g }, v.themes.filter((t) => (t.group ?? '') === g).map(option)) : v.themes.filter((t) => !t.group).map(option))).flat();
}

type View = Pick<AppState, 'files' | 'model' | 'themes' | 'activeTheme' | 'themeModels' | 'loadErrors' | 'paletteOverrides' | 'settings' | 'pairEdits'>;
type Tone = 'alert' | 'warning' | 'info';

/** The severest of `tones`, if any. */
const severest = (tones: Iterable<string>): Tone | undefined => {
  const all = new Set(tones);
  return all.has('alert') ? 'alert' : all.has('warning') ? 'warning' : all.has('info') ? 'info' : undefined;
};

export class TTNav extends HTMLElement {
  private unsub?: () => void;
  private unlink?: () => void;
  /** The contrast target, made once: it keeps itself in step with the setting. */
  private contrast = contrastControl('theme-pick');
  /**
   * On wide screens the closing actions sit at the top right, left of the corner
   * controls; view headers keep clear of them by their width (--loop-w).
   */
  /** Where they are drawn: in the workspace, beside the view's title. */
  private loopHost = h('div', { class: 'loop-host' });
  /** The page's width without its scrollbar, for lines drawn from one edge of the data area to the other. */
  private pageSize = new ResizeObserver(() => document.documentElement.style.setProperty('--page-w', `${document.documentElement.clientWidth}px`));
  private loopSize = new ResizeObserver(([e]) => document.documentElement.style.setProperty('--loop-w', `${Math.ceil(e?.borderBoxSize[0]?.inlineSize ?? 0)}px`));
  private onHash = () => {
    show(resolve(requested(), store.get().files.length > 0));
    scrollToPlace();
  };

  connectedCallback() {
    document.querySelector('main.workspace')?.prepend(this.loopHost);
    this.pageSize.observe(document.body);
    window.addEventListener('hashchange', this.onHash);
    this.unlink = agentLink.subscribe(() => this.render(store.get()));
    let hadFiles = false;
    this.unsub = store.select(
      (s): View => s,
      (v) => {
        const has = v.files.length > 0;
        this.render(v);
        // First files loaded from the Files view: move on to the results.
        if (has && !hadFiles && current === 'files' && requested() === 'files') {
          const first = resolve('issues', true);
          goTo(first);
          fadeIn(first);
        }
        else show(resolve(requested(), has));
        hadFiles = has;
      },
      (a, b) =>
        a.files === b.files &&
        a.model === b.model &&
        a.themes === b.themes &&
        a.activeTheme === b.activeTheme &&
        a.themeModels === b.themeModels &&
        a.loadErrors === b.loadErrors &&
        a.paletteOverrides === b.paletteOverrides &&
        a.pairEdits === b.pairEdits &&
        a.settings === b.settings,
    );
  }

  disconnectedCallback() {
    this.unsub?.();
    this.unlink?.();
    this.contrast.unsub();
    this.loopSize.disconnect();
    this.pageSize.disconnect();
    this.loopHost.remove();
    window.removeEventListener('hashchange', this.onHash);
  }

  private render(v: View) {
    const has = v.files.length > 0;
    // The Issues label and badge sum up the same findings as the cards on top of that view.
    const found = has ? findings(store.get()) : undefined;
    const issueCount = found ? findingTotal(found) : 0;
    const issueTone: Tone | undefined = !found || !issueCount ? undefined : severest(Object.values(findingTones(found)).filter((t): t is Tone => t !== undefined));
    const included = has ? palettesOf(store.get()).palettes.filter((p) => p.included) : [];
    const pairs = has ? pairsOf(store.get()) : undefined;
    /**
     * The count and tone for one tier's pairs view: its color issues, as the view's head counts them (pairs failing
     * contrast or a color-vision check, and status groups too close), so they follow the contrast choice; the tone is
     * the severest of them, by the policy. A check when it has pairs and none fail.
     */
    const tierCount = (tier: 'semantic' | 'component') => {
      const rows = pairs?.rows.filter((r) => r.tier === tier) ?? [];
      if (!rows.length) return undefined;
      const siblings = pairs?.siblings.filter((g) => g.tier === tier && siblingFails(g)) ?? [];
      const tone = severest([
        ...rows.filter((r) => !r.pass).map((r) => r.tone),
        ...rows.filter((r) => r.cvdFails.length).map((r) => r.cvdTone),
        ...siblings.map((g) => g.tone!),
      ]);
      const n = rows.filter((r) => !r.pass || r.cvdFails.length).length + siblings.length;
      return { n, tone, clean: n === 0, label: n ? `${n} color ${n === 1 ? 'issue' : 'issues'}` : 'no color issues' };
    };
    // Each count is led by the severest indication active in that view.
    const counts: Partial<Record<ViewId, { n: number; tone?: Tone; clean?: boolean; label?: string }>> = has
      ? {
          files: { n: v.files.length, tone: v.loadErrors.length ? 'alert' : undefined },
          themes: v.themes.length ? { n: v.themes.length, tone: severest(v.themeModels.flatMap((m) => m.model.issues.map((i) => i.severity))) } : undefined,
          issues: { n: issueCount, tone: issueTone },
          colors: { n: included.length, tone: severest(included.flatMap((p) => p.flags.map((f) => f.severity))) },
          semantic: tierCount('semantic'),
          components: tierCount('component'),
          tokens: { n: v.model.tokens.size },
        }
      : {};

    // Tier views take the names the files use for their layers, as they spell them (`primitives tier`).
    const label = (d: ViewDef): HTMLElement => {
      if (d.id === 'issues' && has) return h('span', null, issueCount ? `Issues found (${issueCount})` : 'No issues found');
      const tier = { colors: 'base', semantic: 'semantic', components: 'component' } as const;
      const t = has && tier[d.id as keyof typeof tier];
      return t ? masked(h('span', null, tierTitle(v.model, t))) : h('span', null, d.label);
    };

    const items = VIEWS.map((d) => {
      const clean = d.id === 'issues' && has && issueCount === 0;
      const disabled = d.soon || (d.needsFiles && !has);
      const c = counts[d.id];
      // The issue count is in the label, so the badge shows only its severity, or a check when there are none.
      const badge = clean || c?.clean
        ? h('span', { class: 'count ok', 'aria-label': c?.label ?? 'none' }, icon('check'))
        : d.id === 'issues' && c?.tone
          ? h('span', { class: `count ${c.tone}`, 'aria-label': c.tone }, severityIcon(c.tone))
          : c && (c.n > 0 || c.tone)
            ? h('span', { class: `count${c.tone ? ` ${c.tone}` : ''}`, 'aria-label': c.label ? `${c.label}${c.tone ? `, ${c.tone}` : ''}` : c.tone ? `${c.n}, ${c.tone}` : undefined }, c.tone ? severityIcon(c.tone) : null, c.n > 0 ? String(c.n) : null)
            : null;
      return h(
        'a',
        {
          class: `nav-item${d.soon ? ' soon' : ''}`,
          href: disabled ? undefined : `#${d.id}`,
          'data-nav': d.id,
          'aria-disabled': disabled ? 'true' : undefined,
          'aria-current': d.id === current ? 'page' : undefined,
          'data-tip': d.tip,
        },
        label(d),
        d.soon ? h('span', { class: 'soon-tag' }, 'Soon') : badge,
      );
    });

    // The two global checks together (contrast target, then theme), then the views.
    const actions = has ? this.loopActions(v) : '';
    this.replaceChildren(
      h('div', { class: 'nav-checks' }, this.contrast.el, this.themePicker(v)),
      h(
        'nav',
        { class: 'nav', 'aria-label': 'Sections' },
        items.slice(0, RESULT_VIEWS),
        h('div', { class: 'nav-sep', role: 'separator' }),
        items.slice(RESULT_VIEWS),
        // Wide screens: what to check, as a tab of its own under the file views (narrower ones keep the cog in the corner).
        h('div', { class: 'nav-sep nav-settings', role: 'separator' }),
        h(
          'a',
          { class: 'nav-item nav-settings', href: '#policy', 'data-nav': 'policy', 'aria-current': current === 'policy' ? 'page' : undefined, 'data-tip': TIP.policy },
          icon('settings'),
          h('span', null, 'What to check'),
        ),
      ),
    );
    this.loopHost.replaceChildren(actions);
    this.loopSize.disconnect();
    if (actions) this.loopSize.observe(actions);
    else document.documentElement.style.setProperty('--loop-w', '0px');
  }

  /**
   * Closing the loop: the fixed file set to take back, and a prompt listing
   * what is still to fix, for an AI assistant or a ticket. At the top right on
   * wide screens, in a footer on narrow ones.
   */
  private loopActions(v: View) {
    // With an agent waiting, the main way out is back to it. When it isn't there, the prompt is.
    const { at } = agentLink.get();
    if (at === 'done') return h('div', { class: 'nav-actions' }, reviewStatus());
    const edited = v.files.filter((f) => !isUnchanged(f));
    const save = h(
      'button',
      {
        type: 'button',
        // In a review the files hold the agent's changes, whether or not one changed any: there is always something to take.
        disabled: !edited.length && at === 'none',
        'data-tip': edited.length || at !== 'none' ? TIP.downloadUpdated : TIP.downloadUpdatedNone,
        // The whole set as received, edited or not, with CHANGES.md: one zip, so the browser doesn't block extra downloads.
        onclick: () => download(`${FIXED_FOLDER}.zip`, fixedSet(store.get(), undefined, openLines(findings(store.get()))), 'application/zip'),
      },
      icon('download'),
      h('span', null, v.files.length === 1 ? 'Get fixed file' : 'Get fixed files'),
    );
    if (at === 'waiting') return h('div', { class: 'nav-actions' }, reviewStatus(), save, handBackButton('primary-neutral'));
    const copy = h(
      'button',
      {
        type: 'button',
        class: 'primary-neutral',
        'data-tip': TIP.copyFixPrompt,
        onclick: async () => {
          const p = fixPrompt(store.get());
          const label = copy.lastElementChild!;
          try {
            await navigator.clipboard.writeText(p.text || 'No corrections needed: every check passes.');
            label.textContent = copiedLabel(p, 'Nothing to fix');
          } catch {
            label.textContent = 'Copy failed';
          }
          setTimeout(() => (label.textContent = 'Copy all as prompt'), 1800);
        },
      },
      icon('copy'),
      h('span', null, 'Copy all as prompt'),
    );
    // Nothing left to fix: no prompt; what was fixed here is the one way out, made prominent.
    if (allClear(store.get())) return edited.length ? (save.classList.add('primary-neutral'), h('div', { class: 'nav-actions' }, save)) : '';
    // The prompt is the main way out: it works whether or not anything was fixed here.
    return h('div', { class: 'nav-actions' }, at === 'gone' ? reviewStatus() : installedNote(), copy, save);
  }

  /** Active theme, shown wherever results depend on it. Theme names come from the files, so the picker is masked. */
  private themePicker(v: View) {
    if (v.themes.length < 2) return '';
    const select = h(
      'select',
      { id: 'tt-theme-pick', 'data-tip': TIP.themePick },
      h('option', { value: ALL_THEMES, selected: v.activeTheme === ALL_THEMES }, 'All themes'),
      themeOptions(v),
    );
    select.addEventListener('change', () => setActiveTheme(select.value));
    return h('div', { class: 'theme-pick' }, h('label', { for: 'tt-theme-pick' }, 'Theme'), masked(select));
  }
}
