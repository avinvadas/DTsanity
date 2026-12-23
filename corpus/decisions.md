# Decisions

Each change to how DTsanity reads design systems, with the systems it comes
from, the numbers before and after, and what it gives up. See “When a rule or
exception is added” in [README.md](README.md).

## 1. Pair colors only where a system shows they are seen together

*2026-11-18 · contrast-text, contrast-ui, contrast-border, contrast-inactive*

The first review of the ten systems found contrast checks right only 37–50%
of the time. Most misreadings were pairs a system never shows together. Four
general ideas replace guessing, each stated as a meaning:

1. **A description's surface wins over the name.** When a token's
   description puts it on a surface (“text on subtle blue accent
   backgrounds”, “on a dark background color”, “tiles on layer 01”), it is
   paired only with backgrounds of that surface; with none, it isn't checked.
   *Atlassian (19), GitLab (2), Carbon (layer borders).*
2. **What can't be seen isn't measured.** A fully transparent foreground draws
   nothing, and a fully transparent background shows whatever is under the
   component, which the files don't say. *GitLab (20 transparent borders),
   Carbon (a gradient's transparent stop).*
3. **A color the same as its background isn't a pair.** It is hidden on
   purpose, or two roles share a color. *Primer (a gutter marker set to the
   background), Backpack (hero text and surface).*
4. **Subtle, muted and decorative lines are exempt, not required.** WCAG
   1.4.11 asks contrast only of a border that shows a component. A line a
   system names subtle, muted, faint or decorative, a divider or a separator,
   is listed as “Low contrast, exempt” (info, not counted), like a disabled
   state. *Carbon, Primer, Designsystemet, Atlassian.* No new check: the
   exempt check (`contrast-inactive`) covers it.

Also: a legacy token's own description (a Figma export's
`attributes.description`) is now read as its description, so idea 1 works on
those files too.

| Check | Precision before | After | Reviewed findings still found |
|---|---|---|---|
| contrast-text | 37% | 76% | 52 → 25 |
| contrast-border | 41% | 90% | 75 → 16 |
| contrast-ui | 50% | 83% | 6 → 4 |

No finding reviewed as right was lost on any system.

**What it gives up.** A token described for a surface DTsanity can't find
among the backgrounds isn't checked at all, even if it fails there (Carbon's
`text-placeholder` sits in fields, and is recorded as a miss). Subtle borders
that do show a component (an input's only edge) are listed, not counted: the
name can't tell, and a person decides.

**Still open, one system each.** Primer writes a translucent token's alpha
beside `$value`, which DTsanity doesn't read yet (5 misreadings); GitLab's
`text.tertiary` is disabled through a deprecated alias; GitLab's tooltip text
sits on a fixed dark surface no name or description states; Backpack's “ON”
means selected, not “on top of”.

## 2. Tiers: the files' names state intent, behavior checks them

*2026-11-16 to 2026-12-03 · tier-reference, tier-base-reference, tier-hardcoded, tier-name-mismatch*

Systems name their tiers in many ways, and the same word means different
tiers in different systems. Rounds 1 to 3 of review settled on two signals
that check each other, stated as meanings:

1. **A clear name decides.** A tier word in a token's top groups, then its
   file name, then its folders, nearest first, says what the system intends.
   A token's own leaf name doesn't count (`layer` in a token name names no
   layer). *Every system with tier names: Designsystemet, SAP Horizon,
   Primer, GitLab.*
2. **Behavior decides only where names don't.** Where no name says anything;
   where the word is ambiguous across systems (`alias`, `global`, `core`:
   the whole group's behavior picks); and where a base-named file or folder
   holds a group that points at another (that group is semantic).
   *Backpack (one base file with two tiers), Open Props, Atlassian.*
3. **A contradiction is asked about once, not overridden.** A clearly named
   group its tokens contradict gets one `tier-name-mismatch` question.
4. **The tool says tiers in the files' own words.** Where the files name no
   tiers, neutral names are used, never DTsanity's own.

Every tier shown says why it was read so.

**Numbers.** Precision before and after wasn't recorded at the time. On the
current record, `tier-hardcoded` is right 42% of the time and
`tier-base-reference` 50%, with many findings reviewed as “depends”: these
are conventions a system may reject, and stay advice.

**What it gives up.** A system whose names mean the opposite of the common
use is read by its names; it says so by declining, or by naming its tiers in
the configuration.

## 3. Themes: variants, folders and names as the files give them

*2026-11-15 to 2026-12-04 · theme detection*

Themes come from the first source that gives them (a DTCG resolver, Tokens
Studio `$themes`, file names, files that define nearly the same tokens, modes
in `$extensions`). The sample systems added these meanings:

1. **A variant file builds on the file it extends.** `dark.dimmed` and
   `dark.high-contrast` are themes of their own, laid over `dark`. *Primer.*
2. **Files that name the same variant are one theme.** `semantic.dark.json`
   and `charts.dark.json` are both the dark theme. *PatternFly, Paste.*
3. **Files called alike are told apart by their folder.** Same-named files in
   `light/` and `dark/`, or one folder per brand, are named by the folder
   that differs. *Paste.*
4. **Alternatives of one set are themes.** Files that share 80% or more of
   their tokens (at least 10) are one theme each. *SAP Horizon.*
5. **A theme name two groups share is given with its group.** “Light” in a
   color-scheme group and in another group stay apart. *Swiss Post.*

**Numbers.** These are reading fixes found on a new set, each with a test;
before them, those sets came out with themes merged, split or named alike.

**Still open.** PatternFly's folder themes come out as three themes, Swiss
Post's ungrouped themes get an odd combined name, and Equinor's per-mode
files aren't fully read as themes.

## 4. A nested component's translucent background sits on its parent

*2026-12-05 · contrast-text, contrast-ui*

A translucent background is blended over what is under it before contrast
is measured, as a screen shows it. Until now that was always the page. A
component whose name extends another's sits inside it (`buttonCounter` in
`button`), so its translucent background is now blended over its parent's
background of the same variant and state (`buttonCounter.danger.bgColor.hover`
over `button.danger.bgColor.hover`). Only where the parent has that same path
past its name; the nearest parent wins (`buttonCounterBadge` sits in
`buttonCounter` before `button`). The report names the parent.

This isn't a convention: it is how the colors are drawn, the same reason
translucent backgrounds were blended at all. *Primer (its button counters).*

**Numbers.** The two Primer findings reviewed as misreadings
(`buttonCounter.danger` and `buttonCounter.outline`, hover) are gone; nothing
reviewed as right was lost.

**What it gives up.** A nested component shown on a parent of another variant
or state is still measured over the parent of its own.

**Where no token is named as the page** (*2026-12-23*), a see-through background
used to be measured as if it were solid. It is now taken to sit on the set's
plainest opaque surface (`background.1`, `bg.body`, `CANVAS_DAY`, `page.bg-default`),
in its own theme, unless its name or description says otherwise. With no such
surface, it isn't measured. *Swiss Post: 18 findings gone, all from hover and disabled
buttons taken as solid.*

**A page has several surfaces** (*2026-12-23*). Most sets hold more than one background
per theme for elevation and emphasis, and nothing says which one a see-through background
is on. The pair has to hold on each, so it is measured over all of them and reported on
the one where it holds least. A surface counts when its name has only words for a page, an
elevation or an emphasis, and its color is near the page's: within 1.6:1, or 1.2:1 when
named strong or emphasis, since those are often fills with text of their own (Primer's
`bgColor.emphasis`, GitLab's `strong` in dark). *GitLab: 12 more findings, avatars and
buttons that hold on the page but not on `background.color.section` in dark; Primer: the
same number, two of them now below their level and not only with color blindness; Helios:
9 more, on transparent buttons that weren't measured before.*

**What it gives up.** A component never placed on some surface is still measured there.
The finding names the surface, so it can be declined.

## 5. Text sits on the page's surfaces, and intensity words say which

*2026-12-06 · contrast-text, contrast-ui, cvd-pair*

Pairing went by the same name: a text token with the background named like
it. The pairs systems test themselves (see
[the cross-check](README.md#the-pairs-systems-declare)) show two things that
misses.

- **Text not tied to a fill of its own also sits on the page's surfaces**
  and on its role's low backgrounds: `fgColor.accent` on `bgColor.default`,
  `bgColor.muted`, `bgColor.inset` and `bgColor.accent.muted`. Low means an
  intensity word after the role word (muted, subtle, subtler, subtlest, weak,
  weaker, weakest, faint, inset). Tied means its role has a background with no
  intensity word (`surface.color.critical` for `foreground.color.critical`),
  or it is for inverse surfaces. A foreground named for a component (words
  before its role word, `tooltip.text.color.subtle`) gets only its role's low
  backgrounds, never the page's: the component decides where it is drawn.
  *Primer's and Paste's declared pairs; Atlassian's descriptions.*
- **The same high intensity word on both sides is not a pair.** On a
  background, emphasis, bold, bolder, strong… name a fill that carries text of
  its own (inverse, on-emphasis); on a text it says how strong the text is.
  Strong text is for weak backgrounds. *Paste's declared pairs; Atlassian's
  bolder text on bolder fills, reviewed as misreadings.* Before the role word
  the same words name what a token belongs to (`action.strong.confirm`), so
  they don't count. *GitLab.*

A description still wins over the name, and now also when it names two
surfaces sharing a noun ("on subtlest and subtler blue accent backgrounds").
Where a description speaks of surfaces DTsanity can't name ("on non-bold
backgrounds"), no surface is added to what the name gives. *Atlassian.*

**Numbers.** Primer's declared pairs DTsanity checks: 23% to 53% (495 of
930). Paste: 1 to 4 of 478. 8 Paste findings of strong text on the strong
fill of the same name are gone. No finding reviewed as right was lost; no
Primer pair DTsanity reports is outside Primer's own list. The new findings
are pairs the systems state themselves: Atlassian's accent text on the
backgrounds its descriptions name, Primer's `display.*.fgColor` on its own
`display.*.bgColor.muted`, GitLab's `text.tertiary` on `background.color.subtle`.

**What it gives up.** Component text that does sit on the page
(`control.fgColor.rest` on `bgColor.default`, declared by Primer) isn't
checked there. Paste's plain role backgrounds (`color-background-error`) are
fills in Paste but would be surfaces by name elsewhere; still paired by name.
A Tokens Studio theme's set name before a token's path (`Dark/color.text…`)
reads as a component name, so Atlassian's text gets its role's low
backgrounds but not the page's.

## Smaller corrections, from the standards

Not rules of DTsanity's own: places where the files were read against what
the standard says.

- `rgb(r, g, b, a)` with four comma arguments reads the fourth as the alpha
  (CSS Color 4), not as a component. *Paste, PatternFly and Helios write
  colors this way.*
- An older file's value already written in DTCG form (a unit or a color
  object) is a value, not a group. *Round 1.*
- “Write the value instead” writes the type a token had only through its
  reference, so the token keeps its type (DTCG 5.2.2), and waits while its own
  type disagrees with the reference's.
- A color written as a formula over other tokens (`hsla({h}, {s}, {l} - 5%, {a})`)
  is calculated as CSS defines it, with legacy formats on. It holds no raw value,
  so it isn't hard-coded. *SAP Horizon: 8 misreadings of tier-hardcoded gone, and
  its pairs measured for the first time (30 below their level).*
- State variants of a step (`70Hover`, `500-hover`) aren't steps of a scale.
- `on-color` names no fill, so it gets no pair; the states of an inverse
  foreground pair with the inverse background.
- Properties a fix keeps under `$extensions` still count when checking that a
  fix didn't change what a token means.

## Still open

Misreadings seen on one system each, waiting for a second system or a
standard before they become rules:

- Primer writes a translucent token's alpha beside `$value`.
- GitLab's `text.tertiary` is disabled through a deprecated alias; its tooltip
  text sits on a fixed dark surface no name or description states.
- Backpack's “ON” means selected, not “on top of” (the segmented control).
- Helios's units and `$modes` keys are read as child tokens. The wider case:
  a key without `$` beside `$value` that holds a plain value
  (`"private": true`, `"group": "cds-colors"`) is reported as a child token,
  while the reports only make child tokens and groups an error (§6.1).

Found by the cross-checks (2026-12-06, see
[README](README.md#cross-checks-with-other-tools)):

- **Pairing by the same name.** Partly settled by
  [§5](#5-text-sits-on-the-pages-surfaces-and-intensity-words-say-which). Left:
  `color-text-destructive` on `color-background-destructive` in Paste (red
  text for light surfaces, paired with the red fill: 2 contrast findings that
  are misreadings), and the recall Primer's and Paste's lists still show (53%,
  4 of 478).
- **The color-blindness model.** DTsanity simulates with Machado 2009.
  Whether to report only what Brettel 1997 also finds is still to decide.
- **Files in a theme.** Equinor's Figma export has one file per mode of each
  collection (`Box.Container`, `Box.Generic`; `Stroke.Thin`, `Stroke.None`);
  DTsanity reads them all into each theme, so 917 tokens are defined twice and
  `Stroke` is both a token and a group. PatternFly's high-contrast themes also
  read the glass, light and dark files; Primer's every theme reads both the
  coarse and the fine size files.
