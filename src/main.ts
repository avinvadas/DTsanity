import './styles.css';
import { pastedSource, readDropped } from './io/load';
import { redo, store, undo } from './state/app';
import { TTFiles } from './ui/files';
import { TTIssues } from './ui/issues';
import { confirmClearAll, filesBar, ingest, markNoTokens, reloadAll, TTLoader } from './ui/loader';
import { installCompare } from './ui/compare';
import { startComparison } from './ui/comparison-start';
import { installSetAsideNote } from './ui/set-aside';
import { watchWrappingTags } from './ui/wrap-watch';
import { openFilesDialog } from './ui/files-dialog';
import { TIP } from './ui/tips';
import { h, icon } from './ui/dom';
import { homeLink } from './ui/logo';
import { TTMobile } from './ui/mobile';
import { goBack, goHome, togglePolicy, TTNav } from './ui/nav';
import { TTPrinciples } from './ui/principles';
import { TTPolicy } from './ui/policy';
import { TTPalettes } from './ui/palettes';
import { TTSemantic } from './ui/semantic';
import { TTSettings } from './ui/settings';
import { TTThemes } from './ui/themes';
import { TTTokens } from './ui/tokens';
import { installTooltips } from './ui/tooltip';
import { initTheme, themeToggle } from './ui/theme';

// The logo in the page's static places (sidebar, landing title); their text stays as the fallback.
document.querySelectorAll('[data-logo]').forEach((el) => el.replaceWith(homeLink(goHome)));

customElements.define('tt-loader', TTLoader);
watchWrappingTags();
customElements.define('tt-files', TTFiles);
customElements.define('tt-issues', TTIssues);
customElements.define('tt-tokens', TTTokens);
customElements.define('tt-settings', TTSettings);
customElements.define('tt-palettes', TTPalettes);
customElements.define('tt-themes', TTThemes);
customElements.define('tt-semantic', TTSemantic);
customElements.define('tt-nav', TTNav);
customElements.define('tt-mobile', TTMobile);
customElements.define('tt-policy', TTPolicy);
customElements.define('tt-principles', TTPrinciples);
installTooltips();
installSetAsideNote();
const comparison = installCompare();
initTheme();
// Top right of the viewport; the phone layout carries its own in its header.
// The same switch serves the landing and the loaded views, so it never moves between them.
// Beside it, the cog that opens the severity policy: global, so it's there with or without files.
document.body.append(
  h(
    'div',
    { class: 'desk-corner' },
    // While the policy is open, an arrow back to the view it was opened from (the cog does the same).
    h('button', { type: 'button', class: 'corner-btn', 'data-only-on': 'policy principles', hidden: true, 'aria-label': 'Back', 'data-tip': TIP.policyBack, onclick: goBack }, icon('arrow-left')),
    h('button', { type: 'button', class: 'corner-btn', 'data-nav-to': 'policy', 'aria-label': 'What to check', 'aria-pressed': 'false', 'data-tip': TIP.policy, onclick: togglePolicy }, icon('settings')),
    themeToggle(),
  ),
);

// The corner's width, which changes as its buttons show and hide: the actions and headers beside it keep clear of it.
const corner = document.querySelector<HTMLElement>('.desk-corner');
if (corner) new ResizeObserver(() => document.documentElement.style.setProperty('--corner-w', `${Math.ceil(corner.offsetWidth)}px`)).observe(corner);

// Under the sidebar's logo, above the checks and tabs: the loaded files (count, last change, actions).
document.querySelector('.sidebar .brand')?.after(
  filesBar([
    { label: 'Add files…', icon: 'plus', tip: TIP.addMoreFiles, act: openFilesDialog },
    { label: 'Reload files', icon: 'refresh', tip: TIP.reload, act: () => void reloadAll() },
    { label: 'Clear all', icon: 'x', tip: TIP.clearAll, act: confirmClearAll },
  ]).el,
);

// Desktop: the appearance switch at the foot of the sidebar (the corner's copy shows where there is no sidebar).
document.querySelector('.sidebar')?.append(h('div', { class: 'sidebar-appearance' }, h('span', null, 'Appearance'), themeToggle()));

store.select(
  (s) => s.files.length > 0,
  (has) => document.body.classList.toggle('has-files', has),
);

// Accept files dropped anywhere on the page. With files in, an overlay says so while they're dragged
// over (desktop only; it takes no clicks and is hidden from screen readers: Add files in the menu
// does the same without dragging, and the file status announces the result).
document.body.append(
  h('div', { class: 'drop-overlay', 'aria-hidden': 'true' }, h('div', { class: 'drop-card' }, icon('plus'), h('strong', null, 'Drop to add files'), h('span', null, 'A file with the same name replaces the loaded one'))),
);
const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes('Files') ?? false;
let depth = 0;
document.addEventListener('dragenter', (e) => {
  if (!hasFiles(e)) return;
  depth++;
  document.body.classList.add('dragging');
  markNoTokens(false);
});
document.addEventListener('dragleave', (e) => {
  if (!hasFiles(e)) return;
  // Leaving the window ends the drag here, whatever the count says.
  const out = e.clientX <= 0 || e.clientY <= 0 || e.clientX >= innerWidth || e.clientY >= innerHeight;
  if (--depth <= 0 || out) {
    depth = 0;
    document.body.classList.remove('dragging');
  }
});
document.addEventListener('dragover', (e) => {
  if (hasFiles(e)) e.preventDefault();
});
// Pasted JSON, anywhere on the page but a text field: checked as a file (pasted.json), added to what is loaded.
// Read only from the paste itself, so the browser asks for no clipboard permission, and it stays on the page.
document.addEventListener('paste', (e) => {
  if ((e.target as HTMLElement | null)?.closest?.('input, textarea, select, [contenteditable]')) return;
  const text = e.clipboardData?.getData('text/plain') ?? '';
  if (!/^\s*[[{"]/.test(text)) return;
  e.preventDefault();
  void ingest(Promise.resolve([pastedSource(text, store.get().files.map((f) => f.name))]));
});

// The footer's npm command: copied on click; the icon turns to a checkmark for 2 seconds, and "Copied" is said aloud.
document.addEventListener('click', async (e) => {
  const btn = (e.target as HTMLElement | null)?.closest?.<HTMLButtonElement>('.foot-copy');
  if (!btn?.dataset.copy) return;
  const note = btn.parentElement?.querySelector<HTMLElement>('.foot-copied');
  try {
    await navigator.clipboard.writeText(btn.dataset.copy);
    btn.classList.add('is-copied');
    if (note) note.textContent = 'Copied';
  } catch {
    if (note) note.textContent = 'Could not copy: select the command to copy it';
  }
  window.setTimeout(() => {
    btn.classList.remove('is-copied');
    if (note) note.textContent = '';
  }, 2000);
});

document.addEventListener('drop', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  depth = 0;
  document.body.classList.remove('dragging');
  if (e.dataTransfer?.files.length) void ingest(readDropped(e.dataTransfer), 'files');
});

// A drag cancelled outside the window (or with Escape) may never send a last dragleave.
const endDrag = () => {
  depth = 0;
  document.body.classList.remove('dragging');
};
window.addEventListener('blur', endDrag);
document.addEventListener('dragend', endDrag);

document.addEventListener('keydown', (e) => {
  if (!(e.metaKey || e.ctrlKey) || e.key.toLowerCase() !== 'z') return;
  const el = e.target as HTMLElement | null;
  // Text fields undo their own typing; a select has none, so the app undoes there.
  if (el?.closest('input, textarea, [contenteditable]')) return;
  e.preventDefault();
  if (e.shiftKey) redo();
  else undo();
});

// A copy written by `dtsanity compare` starts on its two versions of the files.
if (comparison) startComparison(comparison.open);

// Which build this is, for telling a hosted copy from a newer one: in the console and the page source (tt-version), not on the page.
console.info(`DTsanity build ${__VERSION__}`);
