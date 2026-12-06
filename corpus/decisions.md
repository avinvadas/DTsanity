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
- Helios's units and `$modes` keys are read as child tokens.

