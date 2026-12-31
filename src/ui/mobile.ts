import { download, FIXED_FOLDER, fixedSet, isUnchanged } from '../io/export';
import { openCompare } from './compare-phone';
import { fixPrompt } from '../io/prompt';
import type { Fix, Issue, Severity } from '../model/types';
import { allModels, applyFixes, removeFile, store, undo, type AppState } from '../state/app';
import { displayGamut, paintAll, pairCanvas } from './canvas';
import { colorStack, contrastFindings, siblingFindings, visionFindings, type ColorFinding } from './color-issues';
import { allClear, changeText, findingCards, findingChange, findings, openLines, type Findings } from './findings';
import { fixPreview, issueData, issueDetail, issueHead } from './issue';
import { specLinkFor } from './spec-link';
import { targetSelect } from './contrast';
import { fileStatusLine, ingest } from './loader';
import { ACCEPT, readFiles } from '../io/load';
import { fixButton } from './fix-button';
import { h, icon, masked, plural, severityIcon, soft, xButton } from './dom';
import { homeLink } from './logo';
import { scrollToPlace } from './nav';
import { agentLink } from '../state/review';
import { handBackButton, reviewStatus } from './review';
import { themeToggle } from './theme';
import { sampleFamily } from './typefaces';

/**
 * The phone layout (narrow screens, whatever the input): the core loop on
 * one page. Cards for the four kinds of findings on top, each a link to its
 * section, under the files' status, which opens the file list (and Add files); then every finding
 * in one flat list grouped by kind (format, tiers, contrast, color
 * blindness); a card with a fix has its button. Copying lives only in the
 * fixed footer, Copy all as prompt (the main action), beside Get fixed files;
 * the per-group copy buttons are desktop's. The tools for fine
 * control (curve editor, palette grid, re-aliasing, themes matrix) stay on
 * larger screens, as the note under the list says.
 *
 * It reads the same store as the desktop views and reuses their checks,
 * fixes and exports; only the presentation differs.
 */

const SEVERITIES: Severity[] = ['alert', 'warning', 'info'];
const NARROW = '(max-width: 640px)';

export class TTMobile extends HTMLElement {
  private toast = '';
  /** Whether the toast offers Undo (after a fix, not after a copy). */
  private undoable = false;
  private media = matchMedia(NARROW);
  // A fixed skeleton; renders update only its parts, so the loader (and a half-typed link) is never rebuilt.
  private lede = h('p', { class: 'm-lede' }, 'Check design tokens locally for ', h('a', { href: 'https://www.w3.org/community/design-tokens/', target: '_blank', rel: 'noopener' }, 'DTCG'), ' and accessibility');
  private navSlot = h('div', null);
  private fileSlot = h('div', null);
  private loadSection = h('section', { class: 'm-load' }, document.createElement('tt-loader'));
  // Once files are in, adding more is a + in the top bar; the large loader is for the first files only.
  private picker = h('input', {
    type: 'file',
    class: 'visually-hidden',
    tabindex: '-1',
    'aria-hidden': 'true',
    multiple: true,
    accept: ACCEPT,
    onchange: () => {
      if (this.picker.files?.length) void ingest(readFiles(this.picker.files), 'files');
      this.picker.value = '';
    },
  });
  // Between the header and the findings: the files' count and last change, a handle that opens the file list.
  private status = fileStatusLine('span');
  private expanded = false;
  private toggle = h(
    'button',
    {
      type: 'button',
      class: 'm-files-toggle',
      'aria-expanded': 'false',
      'aria-controls': 'm-files-panel',
      onclick: () => this.setExpanded(!this.expanded),
    },
    this.status.el,
    h('span', { class: 'm-chevron' }, icon('chevron')),
  );
  private bar = h('section', { class: 'files-bar m-files' }, this.toggle, h('div', { id: 'm-files-panel', class: 'm-files-panel', hidden: true }, this.fileSlot));
  private issueSlot = h('div', { class: 'm-stack' });
  private toastSlot = h('div', null);
  private footSlot = h('div', null);
  private built = false;
  /**
   * A page shown in place of the findings: the severity policy (the cog in the
   * top bar) or how DTsanity works (the footer link). The arrow closes it; the cog toggles the policy.
   */
  private page: 'policy' | 'principles' | null = null;
  private scrollBefore = 0;
  private content = h('div', { class: 'm-content' });
  private policySection = h('section', { class: 'm-policy', hidden: true });
  private principlesSection = h('section', { class: 'm-policy', hidden: true });
  private back = h('button', { type: 'button', class: 'corner-btn', hidden: true, 'aria-label': 'Back', onclick: () => this.setPage(null) }, icon('arrow-left'));
  private cog = h('button', { type: 'button', class: 'corner-btn', 'aria-label': 'What to check', 'aria-pressed': 'false', onclick: () => this.setPage(this.page === 'policy' ? null : 'policy') }, icon('settings'));
  private onHash = () => {
    if (!this.media.matches) return;
    if (location.hash.split('/')[0] === '#principles') {
      this.setPage('principles');
      scrollToPlace();
    } else if (this.page === 'principles') this.setPage(null);
  };
  private unsub?: () => void;
  private unlink?: () => void;
  private onMedia = () => this.render();

  connectedCallback() {
    this.media.addEventListener('change', this.onMedia);
    window.addEventListener('hashchange', this.onHash);
    this.unlink = agentLink.subscribe(() => this.render());
    this.unsub = store.select(
      (s) => s,
      () => this.render(),
      (a, b) => a.files === b.files && a.model === b.model && a.themeModels === b.themeModels && a.settings === b.settings && a.pairEdits === b.pairEdits && a.past === b.past,
    );
  }

  disconnectedCallback() {
    this.media.removeEventListener('change', this.onMedia);
    window.removeEventListener('hashchange', this.onHash);
    this.unsub?.();
    this.unlink?.();
    this.status.unsub();
  }

  /** The initial state: no page open, the file list closed, at the top. */
  private home() {
    this.scrollBefore = 0;
    this.setPage(null);
    this.setExpanded(false);
    window.scrollTo(0, 0);
  }

  private setPage(page: 'policy' | 'principles' | null) {
    if (page === this.page) return;
    // Come back to the same place on the findings.
    if (!this.page) this.scrollBefore = window.scrollY;
    this.page = page;
    if (page === 'policy' && !this.policySection.firstChild) this.policySection.append(document.createElement('tt-policy'));
    if (page === 'principles' && !this.principlesSection.firstChild) this.principlesSection.append(document.createElement('tt-principles'));
    // The footer link set the hash; leaving the page clears it, so the link works again.
    if (page !== 'principles' && location.hash === '#principles') history.replaceState(null, '', location.pathname + location.search);
    this.content.hidden = !!page;
    this.policySection.hidden = page !== 'policy';
    this.principlesSection.hidden = page !== 'principles';
    this.footSlot.hidden = !!page;
    this.back.hidden = !page;
    this.cog.setAttribute('aria-pressed', String(page === 'policy'));
    window.scrollTo(0, page ? 0 : this.scrollBefore);
  }

  private say(text: string, undoable = false) {
    this.toast = text;
    this.undoable = undoable;
    this.render();
    setTimeout(() => {
      if (this.toast !== text) return;
      this.toast = '';
      this.render();
    }, 4000);
  }

  private render() {
    // Rendered only on narrow screens; the desktop layout is used otherwise.
    if (!this.media.matches) return;
    if (!this.built) {
      this.built = true;
      this.replaceChildren(
        h('header', { class: 'm-head' }, homeLink(() => this.home()), this.picker, h('div', { class: 'm-corner' }, this.back, this.cog, themeToggle())),
        h(
          'main',
          { class: 'm-body' },
          this.content,
          this.policySection,
          this.principlesSection,
          (document.querySelector('.workspace > .page-foot')?.cloneNode(true) as HTMLElement | undefined) ?? '',
        ),
        this.toastSlot,
        this.footSlot,
      );
      this.content.append(this.lede, this.bar, this.navSlot, this.loadSection, this.issueSlot);
      // Opened straight from a link to the page.
      queueMicrotask(this.onHash);
    }
    const s = store.get();
    const has = s.files.length > 0;
    this.lede.hidden = has;
    this.loadSection.hidden = has;
    this.bar.hidden = !has;
    const found = has ? findings(s) : undefined;
    const cards = found ? findingCards(found, (k) => document.getElementById(`m-${k}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), (k) => `#m-${k}`, false) : null;
    // The target every contrast finding is measured against, on the line that counts them.
    const title = cards?.querySelector('.findings-title');
    if (title) {
      const head = h('div', { class: 'm-findings-head' });
      title.before(head);
      head.append(title, h('div', { class: 'contrast-pick' }, h('label', { class: 'pick-label', for: 'm-contrast-pick' }, 'Contrast'), targetSelect(s.settings, 'm-contrast-pick')));
    }
    this.navSlot.replaceChildren(cards ?? '');
    this.fileSlot.replaceChildren(has ? this.files(s) : '');
    this.issueSlot.replaceChildren(...(found ? this.issues(s, found).filter((x): x is HTMLElement => !!x) : []));
    this.toastSlot.replaceChildren(
      this.toast
        ? h('div', { class: 'm-toast', role: 'status' }, this.toast, this.undoable ? h('button', { type: 'button', class: 'link', onclick: () => (undo(), this.say('Undone')) }, 'Undo') : null)
        : '',
    );
    this.footSlot.replaceChildren(has ? this.footer(s) : '');
    paintAll(this);
  }

  private setExpanded(open: boolean) {
    this.expanded = open;
    this.toggle.setAttribute('aria-expanded', String(open));
    (this.toggle.nextElementSibling as HTMLElement).hidden = !open;
  }

  /** The loaded files, each removable, then a row that adds more. */
  private files(s: AppState) {
    return h(
      'ul',
      { class: 'm-filelist' },
      s.files.map((f) => masked(h('li', null, h('span', null, soft(f.name)), isUnchanged(f) ? null : h('span', { class: 'badge changed' }, 'Edited'), xButton('Remove file', () => removeFile(f.id))))),
      h('li', { class: 'm-add-row' }, h('button', { type: 'button', class: 'm-add-file', onclick: () => this.picker.click() }, icon('plus'), 'Add files')),
    );
  }

  private fixOne(fix: Fix) {
    const before = findings(store.get());
    applyFixes([fix]);
    this.say(`Fixed. ${changeText(findingChange(before, findings(store.get())))}`, true);
  }

  private fixAll(fixes: Fix[]) {
    const before = findings(store.get());
    const applied = applyFixes(fixes);
    this.say(`${plural(applied, 'fix', 'fixes')} applied. ${changeText(findingChange(before, findings(store.get())))}`, true);
    return applied;
  }

  /** Every finding in one list, grouped by kind; a kind with nothing to fix says so in one line. */
  private issues(s: AppState, f: Findings) {
    const gamut = displayGamut(s.settings.gamut);
    const themes = s.themeModels.map((m) => m.theme.name);
    // Format and tier issues in two clusters: what is fixed here in one tap, then what needs a change from you.
    const canFix = (i: Issue) => !!i.fix && 'edits' in i.fix;
    const clustered = (issues: Issue[]) => {
      const fixable = issues.filter(canFix);
      const manual = issues.filter((i) => !canFix(i));
      // As on desktop: the count first, by token; the findings report for the group that needs a change.
      const counted = (items: Issue[], one: string, many: string) => {
        const tokens = items.every((i) => i.target);
        const n = tokens ? new Set(items.map((i) => i.target)).size : items.length;
        return `${plural(n, tokens ? 'token' : 'issue')} ${n === 1 ? one : many}`;
      };
      const head = (title: string, action?: Node) => h('h3', { class: 'm-cluster' }, h('span', { class: 'cluster-title' }, title), action ?? null);
      return [
        ...(fixable.length ? [head(counted(fixable, 'can be fixed here', 'can be fixed here')), ...fixable.map((i) => this.issueCard(i, s))] : []),
        ...(manual.length ? [head(counted(manual, 'needs your change', 'need your change')), ...manual.map((i) => this.issueCard(i, s))] : []),
      ];
    };
    const section = (id: string, title: string, cards: HTMLElement[], clear: string, n = cards.length, action?: Node) =>
      h(
        'section',
        { class: 'm-section', id },
        h(
          'h2',
          { class: 'm-section-head' },
          h('span', null, title),
          n ? h('span', { class: 'm-n' }, String(n)) : h('span', { class: 'm-ok', 'aria-label': 'passes' }, icon('check')),
          n && action ? action : null,
        ),
        cards.length ? masked(h('div', { class: 'm-list' }, cards)) : h('p', { class: 'm-clear' }, clear),
      );
    // Grouped by the colors that fail, as on desktop, worst first.
    const models = allModels(s);
    const byWorst = (a: ColorFinding, b: ColorFinding) => SEVERITIES.indexOf(a.sev) - SEVERITIES.indexOf(b.sev) || b.ids.size - a.ids.size;
    const contrast = contrastFindings(f.contrast, models, themes, () => '').sort(byWorst).map((x) => this.colorCard(x, 'pair', gamut));
    const vision = [
      ...visionFindings(f.vision, models, themes, () => '').sort(byWorst).map((x) => this.colorCard(x, 'pair', gamut)),
      ...siblingFindings(f.groups, models, themes, s.settings.cvdDistance, () => '').sort(byWorst).map((x) => this.colorCard(x, 'group', gamut)),
    ];
    return [
      fixButton('m:fixall', { fixes: f.fixable, label: `Fix ${plural(f.fixable.length, 'safe issue')}`, class: 'm-fixall', apply: (fx) => this.fixAll(fx) }),
      section('m-format', 'DTCG format', clustered(f.format), 'Follows the DTCG format.', f.format.length),
      section('m-tiers', 'Tier references', clustered(f.tiers), 'Each tier points the right way.', f.tiers.length),
      section('m-contrast', 'Color contrast', contrast, 'Every pair passes.', f.contrast.length),
      section('m-vision', 'Color-blind accessibility', vision, 'Pairs and status colors stay apart.', f.vision.length + f.groups.length),
      h('p', { class: 'm-note' }, 'Palette curves, re-aliasing and themes are available on a larger screen.'),
    ];
  }

  private issueCard(i: Issue, s: AppState) {
    const file = s.files.find((f) => f.id === i.fileId)?.name;
    const action =
      i.fix && 'edits' in i.fix
        ? h('button', { type: 'button', class: 'm-fix', onclick: () => this.fixOne(i.fix!) }, icon('tool'), h('span', null, soft(i.fix.label)))
        : null;
    const where = file && i.pos ? `${file}:${i.pos.line}` : (file ?? '');
    return h(
      'article',
      { class: `m-item ${i.severity}`, ...issueData(i, where) },
      h('div', { class: 'm-item-head' }, severityIcon(i.severity), issueHead(i, specLinkFor(i.code))),
      issueDetail(i),
      where ? h('small', { class: 'm-where' }, soft(where)) : null,
      action ? fixPreview(i.fix) : null,
      action,
    );
  }

  /** A color finding: what fails, a sample of it, what it fails with and in which themes; then each color and the tokens using it. */
  private colorCard(f: ColorFinding, unit: 'pair' | 'group', gamut: ReturnType<typeof displayGamut>) {
    return h(
      'article',
      { class: `m-item ${f.sev}`, 'data-severity': f.sev },
      h(
        'div',
        { class: 'm-item-head' },
        severityIcon(f.sev),
        h('span', { class: 'issue-head' }, h('strong', { class: 'issue-title' }, f.title), h('small', { class: 'm-count' }, plural(f.ids.size, unit))),
      ),
      h(
        'div',
        { class: 'm-sample' },
        f.sample ? pairCanvas(f.sample.fg, f.sample.bg, f.sample.glyph, gamut, sampleFamily(f.sample.of)) : null,
        h('div', null, h('p', null, f.lead), f.points.length ? h('ul', { class: 'm-results' }, f.points.map((p) => h('li', null, p))) : null),
      ),
      f.themes.size ? h('div', { class: 'm-themes' }, h('small', { class: 'ct-role' }, f.themes.size === 1 ? 'Theme' : 'Themes'), [...f.themes].map((t) => h('span', { class: 'theme-tag' }, t))) : null,
      colorStack(f, gamut),
    );
  }

  /** The two ways out, always in reach: the prompt for what's left, and the fixed set once something changed. */
  private footer(s: AppState) {
    const { at } = agentLink.get();
    if (at === 'done') return h('footer', { class: 'm-foot review' }, reviewStatus());
    const changed = s.files.some((f) => !isUnchanged(f));
    const copy = async () => {
      const p = fixPrompt(store.get());
      try {
        await navigator.clipboard.writeText(p.text || 'No corrections needed: every check passes.');
        this.say('Findings report copied');
      } catch {
        this.say('Copy failed');
      }
    };
    const save = h(
      'button',
      { type: 'button', class: 'm-secondary', disabled: !changed && at === 'none', onclick: () => download(`${FIXED_FOLDER}.zip`, fixedSet(store.get(), undefined, openLines(findings(store.get()))), 'application/zip') },
      icon('download'),
      s.files.length === 1 ? 'Get fixed file' : 'Get fixed files',
    );
    if (at === 'waiting') return h('footer', { class: 'm-foot review' }, reviewStatus(), handBackButton('m-primary'), save);
    const copyButton = h('button', { type: 'button', class: 'm-primary', onclick: copy }, icon('copy'), 'Copy all as prompt');
    // Once anything changed: how it looks, original against fixed. A square button, beside the two ways out.
    const look = changed ? h('button', { type: 'button', class: 'm-secondary m-look', 'aria-label': 'Preview changes', onclick: () => openCompare() }, icon('eye')) : null;
    // Nothing left to fix: no prompt; what was fixed here is the one way out, filling the footer.
    if (allClear(s)) return changed ? h('footer', { class: 'm-foot clear has-look' }, (save.classList.replace('m-secondary', 'm-primary'), save), look) : '';
    return h(
      'footer',
      { class: `m-foot${look ? ' has-look' : ''}` },
      copyButton,
      save,
      look,
    );
  }
}
