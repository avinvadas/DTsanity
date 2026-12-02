import type { Fix, Issue } from '../model/types';
import { ruleTitle } from '../model/rules';
import { h, soft } from './dom';
import { TIP } from './tips';

/**
 * The parts every issue shows, on both layouts, in one order:
 * Title (the rule, in a few words) · target (the token or group) · detail
 * (only what the two leave out). The rule code, severity, target and place
 * ride along as data attributes, so tools reading the page get them whole.
 */

/** Machine-readable attributes for an issue's element. */
export const issueData = (i: Issue, where: string): Record<string, string | undefined> => ({
  'data-rule': i.code,
  'data-severity': i.severity,
  'data-target': i.target,
  'data-where': where || undefined,
});

/** The title line: the rule's name, then the token or group it's about. */
export const issueHead = (i: Issue, extra?: Node | null) =>
  h(
    'span',
    { class: 'issue-head' },
    h('strong', { class: 'issue-title', title: i.code }, ruleTitle(i.code)),
    i.target ? h('code', { class: 'issue-target' }, soft(i.target)) : null,
    extra ?? null,
  );

/** What a fix changes: the value as it is now → as it will be. Nothing for a fix that changes a setting. */
export const fixPreview = (fix: Fix | undefined) =>
  fix?.preview
    ? h(
        'span',
        { class: 'preview' },
        h('code', { class: 'before', 'data-tip': TIP.fixBefore }, soft(fix.preview.before)),
        // The suggested value on a line of its own, under the current one, so the two read apart.
        h('span', { 'aria-label': 'becomes' }, ' →'),
        h('br'),
        h('code', { class: 'after', 'data-tip': TIP.fixAfter }, soft(fix.preview.after)),
      )
    : null;

export const issueDetail = (i: Issue) => (i.message ? h('p', { class: 'issue-detail' }, soft(i.message)) : null);
