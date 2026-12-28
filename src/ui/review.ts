import { paintStyle } from '../color/format';
import { tokenColor } from '../semantic/pairs';
import type { Token } from '../model/types';
import type { Draft, HandedBack } from '../io/comparison';
import { exportAs, exportText, isUnchanged } from '../io/export';
import { store } from '../state/app';
import { agentLink, choose, decisionOn, reviewCounts, sourceOf } from '../state/review';
import { aboutText, causesOf, placeText } from '../state/outcome';
import { h, icon, masked, plural, soft } from './dom';
import type { Ends } from './line';
import { TIP } from './tips';

/**
 * Going through an agent's changes (`dtsanity compare … --review`): beside each change, whose value it has, and at
 * the top right, how far one has come and the button that hands the result back. There is nothing to type
 * here: what a change is for is said to the agent, in the conversation it is waiting in.
 */

const chip = (t: Token | undefined) => {
  const color = tokenColor(t, true);
  return color ? h('span', { class: 'cmp-chip', style: `background:${paintStyle(color, store.get().settings.gamut)}`, 'aria-hidden': 'true' }) : null;
};

/**
 * Keep or Put back, for the change seen in a token in one theme; `adjust` is the button that picks another value,
 * where the view has one. Nothing outside a review, or where neither the agent nor the person changed anything.
 */
export function choiceControl(seenIn: string, theme: number, label: string | null, adjust?: (own: boolean) => HTMLElement[]): HTMLElement | null {
  const s = store.get();
  if (!s.baseline?.review) return null;
  const id = sourceOf(s, seenIn, theme);
  if (!id) return null;
  const d = decisionOn(s, id, theme);
  const where = s.themeModels[theme]?.theme.name;
  const button = (to: 'agent' | 'original', text: string, tip: string, t: Token | undefined) =>
    h(
      'button',
      { type: 'button', class: d.choice === to ? 'on' : '', 'aria-pressed': String(d.choice === to), 'aria-label': `${text}: ${id}${where ? `, ${where}` : ''}`, 'data-tip': tip, 'data-choice': `${to}|${id}|${theme}|${seenIn}`, onclick: () => choose(store.get(), id, theme, to) },
      chip(t),
      text,
    );
  // One base color can cause many: here those of the token in view, and how many there are elsewhere.
  const caused = (causesOf(s).get(id) ?? []).filter((f) => f.at.some((x) => !x.theme || x.theme === where));
  const mine = caused.filter((f) => f.tokens.includes(seenIn));
  const shown = (mine.length || id !== seenIn ? mine : caused).slice(0, 3);
  const rest = caused.length - shown.length;
  // The menu it opens stands beside the buttons, not among them.
  const [pick, menu] = adjust?.(d.choice === 'person') ?? [];
  return masked(
    h(
      'div',
      { class: `review-choice ${d.choice}` },
      label ? h('span', { class: 'review-part' }, label) : null,
      h(
        'span',
        { class: 'segmented', role: 'group', 'aria-label': `Your choice for ${id}${where ? ` in ${where}` : ''}` },
        d.agents ? button('agent', 'Keep', TIP.reviewKeep, d.proposed) : null,
        d.added ? null : button('original', 'Put back', TIP.reviewBack, d.was),
        pick,
      ),
      menu,
      d.choice === 'person' ? h('small', { class: 'review-yours' }, 'Yours') : null,
      id !== seenIn ? h('small', { class: 'review-through', 'data-tip': TIP.reviewThrough }, 'through ', soft(id)) : null,
      caused.length
        ? h(
            'ul',
            { class: 'review-causes' },
            shown.map((f) => h('li', null, icon('alert-triangle'), h('span', null, h('b', null, f.worse ? 'Makes worse: ' : 'New problem: '), `${f.title} · `, soft(aboutText(f)), ` · ${placeText(f, where)}`))),
            rest ? h('li', null, shown.length ? null : icon('alert-triangle'), h('span', null, shown.length ? `and ${rest} more${id !== seenIn ? ' elsewhere' : ''}` : `Causes ${plural(rest, 'problem')} elsewhere`)) : null,
          )
        : null,
    ),
  );
}


/** How far one has come, for beside the button: short, with the whole of it as its tooltip. */
export function reviewStatus(): HTMLElement {
  const { at } = agentLink.get();
  if (at === 'gone') return h('p', { class: 'review-status', role: 'status' }, 'Your agent isn’t waiting right now');
  if (at === 'done') return h('p', { class: 'review-status', role: 'status' }, icon('check'), 'Handed back to agent');
  const n = reviewCounts(store.get());
  const back = n.back + n.partly;
  const yours = n.adjusted + n.own;
  const all = [`The agent changed ${plural(n.changed, 'token')}`, `${n.kept} kept`, n.back ? `${n.back} put back` : '', n.partly ? `${n.partly} put back in some themes` : '', n.adjusted ? `${n.adjusted} adjusted` : '', n.own ? `${n.own} changed by you elsewhere` : ''].filter(Boolean).join(' · ');
  return h('p', { class: 'review-status', role: 'status', 'data-tip': all }, [n.kept || !(back + yours) ? `${n.kept} kept` : '', back ? `${back} put back` : '', yours ? `${yours} changed by you` : ''].filter(Boolean).join(' · '));
}

/** The way out while an agent waits, where “Copy all as prompt” is otherwise. */
export function handBackButton(cls: string): HTMLButtonElement {
  const button: HTMLButtonElement = h('button', { type: 'button', class: cls, 'data-tip': TIP.handBack, onclick: () => ((button.disabled = true), void handBack()) }, icon('check'), h('span', null, 'Hand back to agent'));
  return button;
}

const post = (what: string, body: unknown) =>
  fetch(new URL(what, location.href), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then((r) => {
    if (!r.ok) throw new Error(String(r.status));
  });

const edited = () => store.get().files.filter((f) => !isUnchanged(f));

let drafting: number | undefined;

async function handBack() {
  clearTimeout(drafting);
  const notes: string[] = [];
  const files = edited().map((f) => {
    const out = exportAs(f, f.converted ? 'original' : 'dtcg');
    notes.push(...out.notes.map((n) => `${f.name}: ${n}`));
    return { name: f.name, text: out.text };
  });
  try {
    await post('done', { files, notes } satisfies HandedBack);
  } catch {
    return agentLink.set({ at: 'gone' });
  }
  agentLink.set({ at: 'done' });
  sent = drafted();
  document.title = 'Handed back · DTsanity';
  // Nothing done here goes anywhere anymore.
  for (const view of document.querySelectorAll<HTMLElement>('main.workspace > .view, .files-bar')) view.inert = true;
  const close = h('button', { type: 'button', class: 'primary-neutral', onclick: () => dialog.close() }, 'OK');
  const dialog = h(
    'dialog',
    { class: 'choice-dialog', 'aria-labelledby': 'tt-handed-back' },
    h('header', { class: 'choice-head' }, h('h2', { class: 'choice-title', id: 'tt-handed-back' }, 'Handed back to agent')),
    h('div', { class: 'choice-body' }, h('p', null, 'Go back to your conversation with it. It reads your choices back to you there, and your files change only after your yes.'), h('p', null, 'You can leave this tab open: what comes next opens here too.')),
    h('footer', { class: 'dialog-foot' }, close),
  ) as HTMLDialogElement;
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}

/** Keep in touch with the command that waits, and give it what one has done as one goes. */
export function startReview(): void {
  document.body.classList.add('reviewing');
  agentLink.subscribe(({ at }) => document.body.classList.toggle('agent-waiting', at === 'waiting'));
  agentLink.set({ at: 'waiting' });
  // What was done before it was cut off is with the command already.
  sent = drafted();
  document.title = 'Your turn · DTsanity';
  store.subscribe((s, prev) => {
    if (s.files === prev.files && s.baseline === prev.baseline) return;
    clearTimeout(drafting);
    // Cleared while the agent waits: the page starts again on what is under review, with the choices made.
    if (!s.baseline?.review && agentLink.get().at === 'waiting') return location.reload();
    drafting = window.setTimeout(() => void keepDraft(), 400);
  });
}

const over = () => agentLink.get().at === 'done';

// Kept with the command as one goes, so nothing is lost when either side is cut off.
let sent = '';
const drafted = () => JSON.stringify(edited().map((f) => ({ name: f.name, text: exportText(f) })) satisfies Draft);
async function keepDraft() {
  if (over() || !store.get().baseline?.review) return;
  const now = drafted();
  if (now === sent) return;
  await post('draft', { files: JSON.parse(now) as Draft }).then(() => (sent = now), () => {});
}

/** How the review follows the line to the command. Its tab goes to another comparison only once nothing on it would be lost. */
export const reviewEnds: Ends = {
  free: () => drafted() === sent,
  here: (there) => {
    if (over() || there === (agentLink.get().at === 'waiting')) return;
    agentLink.set({ at: there ? 'waiting' : 'gone' });
    if (!there) return;
    // Another run of the command, which may not have the latest.
    sent = '';
    void keepDraft();
  },
};

/** After a choice redraws the view, focus goes back to the button that was pressed. */
export function keepChoiceFocus(root: HTMLElement, draw: () => void) {
  const at = (document.activeElement as HTMLElement | null)?.dataset.choice;
  const mine = at && root.contains(document.activeElement);
  draw();
  if (mine) root.querySelector<HTMLElement>(`[data-choice="${CSS.escape(at)}"]`)?.focus({ preventScroll: true });
}
