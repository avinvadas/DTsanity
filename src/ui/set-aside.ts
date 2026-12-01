import { NO_TOKENS_INSIDE, NOT_A_TOKEN_FILE } from '../io/load';
import { dismissSetAside, store, type SetAside } from '../state/app';
import { severityIcon } from './dom';
import { toast } from './toasts';

const NONE: SetAside[] = [];

/** How many names a reason lists before “and N more”. */
const SHOWN = 5;

const names = (list: SetAside[]) => {
  const shown = list.slice(0, SHOWN).map((x) => x.name.split('/').at(-1)!);
  return list.length > SHOWN ? `${shown.join(', ')} and ${list.length - SHOWN} more` : shown.join(', ');
};

/**
 * A note about files the last load set aside: files that aren't token files by
 * their type (a CSS module, a README), and JSON with no design tokens in it (a
 * translation, a config). Not findings: they aren't counted or reported. A
 * toast that stays, across pages, until closed or the next load; the Files
 * view lists them all, beneath the files loaded. Installed once.
 */
export function installSetAsideNote() {
  let note: HTMLElement | undefined;
  store.select(
    // This load's files only: the earlier ones are listed in the Files view.
    (s) => (s.setAsideNote ? s.setAside.slice(-s.setAsideNote) : NONE),
    (list) => {
      // A new load replaces the note; closing it here isn't the reader dismissing it.
      const old = note;
      note = undefined;
      old?.remove();
      if (!list.length) return;
      const byType = list.filter((x) => x.why === NOT_A_TOKEN_FILE);
      const empty = list.filter((x) => x.why === NO_TOKENS_INSIDE);
      const other = list.filter((x) => x.why !== NOT_A_TOKEN_FILE && x.why !== NO_TOKENS_INSIDE);
      const parts = [
        byType.length ? `not token files: ${names(byType)}` : '',
        empty.length ? `JSON with no design tokens in it: ${names(empty)}` : '',
        other.length ? names(other) : '',
      ].filter(Boolean);
      const el = toast(`${list.length === 1 ? '1 file' : `${list.length} files`} set aside`, `${parts.join('; ').replace(/^./, (c) => c.toUpperCase())}. They weren't checked, and aren't counted.`, undefined, undefined, {
        keep: true,
        lead: severityIcon('info'),
        onClose: () => note === el && dismissSetAside(),
      });
      note = el;
    },
    (a, b) => a.length === b.length && a.every((x, i) => x === b[i]),
  );
}
