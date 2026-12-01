import { specLink } from '../policy/spec';
import { h, icon } from './dom';

/**
 * A finding's link to the DTCG section it stands on ("DTCG 5.1"), opening the
 * spec in a new tab. Hovering it previews the section: its title, what it says
 * in short, and whether it is required or advice.
 */
export function specLinkFor(code: string): HTMLElement | null {
  const s = specLink(code);
  if (!s) return null;
  return h(
    'a',
    {
      class: 'spec-link',
      href: s.url,
      target: '_blank',
      rel: 'noopener',
      'aria-label': `DTCG ${s.title}, opens the spec in a new tab`,
      'data-tip-title': `DTCG ${s.title}`,
      'data-tip': s.summary,
      'data-tip-note': `${s.required ? 'Required' : 'Advice'} · Opens the spec in a new tab`,
      // A link in a list line's header: it opens the spec without opening or closing the line.
      onclick: (e: Event) => e.stopPropagation(),
    },
    s.label,
    icon('external'),
  );
}
