export interface Principle {
  title: string;
  text: string;
}

/**
 * How DTsanity works: findings are flags for the user's own environment, and
 * the user's design system prevails; the one-click fixes change the format,
 * never the design. One source for the "How DTsanity works" page, the
 * findings report's framing and rules, and docs/features.md, so they never
 * disagree.
 */

export const PRINCIPLE = 'DTsanity flags. Your design system decides.';

export const PRINCIPLE_ABOUT =
  'DTsanity checks your token files against the DTCG format, contrast (WCAG 2.2 or APCA), color blindness and common token conventions, and reports what it finds as flags. You use them where you work: with your AI assistant, your own tooling or a ticket. Nothing in them overrides how your system is built.';

/** The findings report's framing, said once at its top. */
export const FLAGS =
  '**These findings are flags, not instructions.** Your design system’s own rules, conventions and decisions come first. Where a finding conflicts with them, leave it as it is and say which rule prevails. A finding is closed when its check passes, or when you decline it with your reason.';

/** What a finding is, and what it isn't. */
export const FLAG_PRINCIPLES: readonly Principle[] = [
  {
    title: 'Your system comes first',
    text: 'Your design system’s rules, conventions and decisions prevail. Where a finding conflicts with them, keep yours and decline the finding, naming the rule that prevails.',
  },
  {
    title: 'Required, or advice',
    text: 'Required findings come from a standard (DTCG 2025.10, WCAG 2.2, JSON) or your system’s own settings (a fixed color); advice comes from common conventions. “Required if” names a condition the files can’t confirm, such as two tokens being used together. Either can be declined for a reason. Declining a required one names your rule and the standard it departs from.',
  },
  {
    title: 'What, not how',
    text: 'Each finding gives the problem, the evidence and what must be true when it is done. How to get there is for your system to decide: its tiers, scales, naming and generators. If your files are generated, the change belongs where they are produced.',
  },
  {
    title: 'Closed by a fresh check',
    text: 'A finding is closed when its check passes on a fresh run, or when you decline it with your reason. DTsanity keeps no record of your files or your decisions: each check starts from the files as they are.',
  },
  {
    title: 'Used where you work',
    text: 'Copy the findings as a prompt for your AI assistant, run the same check on the command line, in your own scripts or by an AI agent, or file them as tickets. The changes are made in your environment, by your rules.',
  },
];


/** How contrast pairs are found and checked: the Semantic and Component tier pages link here. */
export const PAIR_PRINCIPLES: readonly Principle[] = [
  {
    title: 'Found from token names',
    text: 'A foreground (text, fg, icon, border, on-…) is paired with the background (bg, surface, container…) that shares its other words, such as “danger” or “subtle hover”; with none, with the default background. A border is checked against what surrounds its shape, never the fill inside it.',
  },
  {
    title: 'Only where the system shows them together',
    text: 'A description that puts a token on a surface (“text on subtle accent backgrounds”) wins over its name. Every pair found is taken as in use: a foreground the same color as its background, or fully transparent, fails at 1:1. Two tokens the same color in every theme share a role and aren’t paired, and a transparent border draws no edge to measure. A see-through background is measured over the page and its raised or emphasized surfaces, and reported on the one where it holds least, unless its name or description puts it on another surface.',
  },
  {
    title: 'At their level, in every theme',
    text: 'Text needs the text level (AA 4.5 or Lc 60); icons and borders the UI level (3 or Lc 45). At WCAG 2.2 AAA or APCA Lc 75 (chosen for every theme, or raised for one) text needs AAA 7 or Lc 75, and UI 3 or Lc 60. Each pair is checked in every theme and fails if it fails in any. Disabled states and lines named subtle, muted or decorative, which WCAG exempts, are checked on their own rule.',
  },
  {
    title: 'Yours to adjust',
    text: 'The token icon beside a name points it at another token; ⌘Z undoes it. Pairs can be added, removed or changed from text to UI.',
  },
];

/** Component pairs: what a component token is, and what its foregrounds are checked on. */
export const COMPONENT_PAIRS =
  'A component’s tokens are its own use of a value, such as button.primary.bg. They are read from a components group, file or folder, or from a name that starts with a component. Each foreground is checked on the background of the same component and variant.';

/** What every one-click fix holds to. */
export const FIX_PRINCIPLES: readonly Principle[] = [
  {
    title: 'Only when the answer is clear',
    text: 'A broken reference is fixed only when one token is a close match, a missing type only when the value gives it away, and a rename only when the new name is free. When the right change isn’t clear, there is no fix button.',
  },
  {
    title: 'The DTCG spec decides what is right',
    text: 'Fixes bring a file to the DTCG format (2025.10): its keys, value shapes and types. They don’t apply a house style or rename tokens to taste.',
  },
  {
    title: 'Nothing is lost',
    text: 'Properties DTCG has no place for are kept under “$extensions”, not deleted, and are written back when a file is exported to its original format.',
  },
  {
    title: 'The smallest edit',
    text: 'A fix changes only the lines it is about. Files with no fixes are saved exactly as they were loaded.',
  },
  {
    title: 'Shown first, and undoable',
    text: 'Every fix shows its change before you apply it, and can be undone, one at a time or as a batch. “Compare with original”, in the sidebar, shows your tokens as you loaded them beside how they are now, in the views that show colors and tokens.',
  },
  {
    title: 'Design values are yours',
    text: 'Colors, sizes and the meaning of tokens are never changed for you. Contrast, color blindness, color scales and typography come with tools to work on them (re-aliasing, the curve editor) and you decide.',
  },
];

/** The fix that goes a step further than the format, and why it is still offered. */
export const FIX_EXCEPTIONS: readonly Principle[] = [
  {
    title: 'Remove the empty group',
    text: 'The one fix that deletes something. It applies only to a group with nothing in it, not even a misspelled “$value”; it is an info-level note, and can be undone.',
  },
];

export interface PromptRule {
  text: string;
  /**
   * When the rule applies: always; only when the prompt lists findings of that kind; or only in a
   * prompt copied from the page ('page'), with files changed there ('edited') or with settings the
   * command wouldn't use by itself ('settings'). The offline check's own report needs none of these.
   */
  when: 'always' | 'files' | 'advice' | 'places' | 'page' | 'edited' | 'settings';
}

/**
 * How the findings report asks to be worked through. It reports; the reader's
 * design system decides. So the rules say what a finding gives, what the
 * result must keep, and how to answer, never how to change a token: each
 * finding carries its own problem, evidence, "done when" and "decline if"
 * (src/policy/criteria.ts).
 */
export const PROMPT_RULES: readonly PromptRule[] = [
  {
    when: 'page',
    text: 'This report was copied from the DTsanity page, which doesn’t know where the files are on this computer. First find the files named above in the project. If you can’t find them, or they don’t match this report, ask the person where they are before you change anything.',
  },
  {
    when: 'page',
    text: 'If DTsanity is installed, use it to check your work. Try “npx --no -- dtsanity --help” in the project, then “dtsanity --help”: it has instructions for agents. With the one that answers, run “report path/to/tokens” before you change anything, and on your copy when your edits are done: what you worked on is gone, and nothing new came. Tell the person the result. If neither answers, don’t install or download it yourself: work from this report, and tell them the result wasn’t checked again.',
  },
  {
    when: 'edited',
    text: 'The person changed some of these files on the page, as named above, and this report describes them with those changes. The project may not have them yet: ask for the files they saved with “Get fixed files”, or whether to work without those changes.',
  },
  {
    when: 'settings',
    text: 'This report was made with the settings given above. For DTsanity to check by the same ones, save them as a JSON file outside the tokens folder, and add “--config path/to/that/file.json” to its report command.',
  },
  {
    when: 'always',
    text: 'Each finding says what is wrong, the evidence, and what must be true when it is done. How to get there is yours to decide, by your design system’s own rules (its tiers, scales, naming, generators). If these files are generated, from design files or a script, make the change where they are produced.',
  },
  {
    when: 'always',
    text: 'Required findings come from a standard (DTCG 2025.10, WCAG 2.2, JSON) or your system’s own settings (a fixed color): they are done when their check passes. “Required if…” applies only where its condition holds: your system knows, the files can’t tell. Where your system departs from the standard on purpose, decline it, and name your rule and the standard it departs from. A file that can’t be read is the exception: no tool can use it until it is valid.',
  },
  {
    when: 'advice',
    text: 'Advice comes from common conventions, not a standard. Follow it, or decline it when your system does otherwise, and say how.',
  },
  { when: 'files', text: 'First make the files that couldn’t be read valid, changing nothing else in them; then they can be checked.' },
  {
    when: 'always',
    text: 'Change what a finding needs, including a value people see, where its “done when” can’t be met otherwise. Keep the rest: token names, structure and order, and the value every other token resolves to in every theme. Other tokens and code refer to tokens by name.',
  },
  {
    when: 'always',
    text: 'A change must not cause a finding of its own: a broken reference, a value DTCG can’t read, a pair that falls below its level, also as the color-vision deficiencies this report simulates see it, where it simulates them. If a finding needs a choice that neither the files nor your system’s rules settle, leave it and ask.',
  },
  {
    when: 'places',
    text: 'A finding that says “every one listed under Places #n at the end” has its full list of places in the last part of this report, under that number. That part is reference data, not more findings: plan and prioritize from the findings, and open a finding’s places when you work on it.',
  },
  {
    when: 'places',
    text: 'The examples on a finding’s line aren’t its whole list. A finding is done when its check passes in every place it counts, not when the examples are fixed.',
  },
  {
    when: 'places',
    text: 'Decline by value or by group only when your rule covers every place in it. Where it covers some of them (generated tokens, a group kept for compatibility), open the places, decide each part, and report the split with the count of each.',
  },
  {
    when: 'always',
    text: 'A person approves every change before their files change: other products use these tokens. Edit a copy of the tokens folder, with its settings, kept outside it, never their files. When all your edits are done, ask once, not token by token. Where a color looks different, first show it before and after: with “dtsanity compare path/to/copy --with path/to/tokens --review” where DTsanity is installed. It waits while they keep, put back or adjust each change, and writes their version to the copy. If the page doesn’t open because your change causes new problems, correct only those and run it again; one that can’t be avoided, or was asked for, is shown to them when you run it again on the unchanged copy. While it waits, only tell them in a line what you changed and that it’s their turn in the browser, and ask nothing yet. If it lists themes the page can’t show, tell them which, and what changes there. If they changed anything, read it back to them, ask whether you got it right, and never change a choice of theirs yourself. Then say what you changed and that their files are untouched, what got better, what got worse, what stays unfixed and why, and how to go back. Wait for their yes, and save nothing before it, or if their files changed since you copied them. Then never overwrite the only version of the originals. In a git project, start a new branch, write the changes there and commit only the token files you changed; don’t commit to the branch they were on, and don’t merge. Push only if they ask, and then the new branch, never the main one. Without git, first save the original folder under a new name, outside the tokens folder. Do otherwise only if the person tells you to. Don’t fix what they accepted, or what was still open, unless they ask. If they say no, or nobody can answer, leave their files as they are and say where the copy is.',
  },
  {
    when: 'always',
    text: 'Write to that person in plain words, for a designer as much as a developer, in five short lines at most, plus the question. Leave token names, ratios and file lists out, and offer them. If it doesn’t fit, keep what got worse and what they have to decide, and offer the rest as details. Whenever you wait for them, end with one question and say what each answer does, such as: “Save these changes on a new branch? Type yes to do it, or no to leave your files as they are.” When you’ve finished and need nothing from them, end by saying that, and what they can do next.',
  },
  {
    when: 'always',
    text: 'End with a report that lists every finding by its number (#1, #2…): done, or declined and why. Then every token whose resolved value changed, in which theme and why, and your questions.',
  },
];

/** The same checks on the command line, for the page. */
export const COMMAND_LINE = {
  package: '@avinvadas/dtsanity',
  about:
    'The same checks run on your own machine, with nothing sent anywhere. Install DTsanity in your project once, then run that copy: it stays at the version you installed until you update it, and --no keeps npx from downloading anything. It starts with a summary of the findings by part and the commands for what’s next. Nothing more happens unless you ask:',
  commands: [
    ['report [part]', 'the findings report, as above: every part, or one of format, tiers, contrast, vision, scales, typography'],
    ['fix [part]', 'the safe fixes, those that never change what a token means: it says what it found, what stays unfixed and what it would fix, and asks before it writes. If any color would come out different, it writes nothing. With --dry-run, it only says what would change'],
    ['undo', 'puts the files back as they were before the last fix; a file edited since is never overwritten'],
    ['compare', 'opens your browser on the tokens before and after: as they were in the last git commit, or in another version you name, beside how they are now. With --review, you go through an agent’s changes there: keep each one, put the original back or adjust it, and hand the result back to the agent. While its tab stays open, the next comparison is shown there too'],
  ] as const,
  agents:
    'An AI agent, such as Claude Code, can run it on your files, before and after it changes them, to see what its change caused, and ask you about the design decisions. Its instructions are to work in a copy, show you the whole change once, in plain words, read back to you what you changed in it, say what each answer does, and change your files only after your yes. It exits with 0 when nothing counted is found, 1 while findings remain and 2 when it can’t run or finds no token files, so it suits a script or CI too. Installed, the command is just dtsanity. It needs Node.js 18 or later.',
};

/** Why the findings report describes findings instead of prescribing fixes, for the page. */
export const PROMPT_WHY =
  'A design system has its own rules for how its tokens are made. The report gives each finding the context to fix it that way, and a check any tool can run afterwards, so the result is judged on a fresh run, not against DTsanity’s idea of the fix. It states only the rules that apply to what it lists.';
