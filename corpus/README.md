# The maturity record

DTsanity is tested against the token files of real design systems
([samples/](../samples/README.md)). This folder keeps what those tests taught:
a reviewed verdict for findings on each system, and the grade each check has
earned from them. It only grows; a new system adds evidence, and nothing is
reset.

The goal is not to detect every issue. It is to report the right ones with
very high probability, from a small number of general rules that hold across
systems.

## What is here

- `verdicts/<set>.json`: the reviewed verdicts for one design system. Edited by
  people and by the review agent; each verdict says who gave it.
- `queue/<set>.json`: the findings of that system still waiting for a verdict
  (generated).
- `report.md` and `report.json`: the grades (generated).

Run `node scripts/corpus.mjs` to refresh the queue and the report, after
`npm run build:cli`. With `--check` it fails when a finding reviewed as right
is no longer found.

## Verdicts

Each finding the offline check lists gets one verdict:

- **right**: a real issue in that system.
- **misreading**: DTsanity read the system wrong (a divider taken for a
  component border, a state taken for a scale step).
- **depends**: a convention this system can reasonably reject. Left for a
  person to give.

A finding is named by its rule and what it is about (its tokens, file and
themes), not by line numbers, measured values or wording, so a verdict
survives edits elsewhere and rewording. A verdict still counts when the report
groups its tokens differently (`a.{b, c}`, one line for several files, theme
names written another way): it is matched by the check and the tokens it
names, and a pair or a group of siblings must still be found together.

```json
{
  "set": "carbon",
  "verdicts": {
    "contrast-border · `border-subtle-00` on `background` (UI part)": {
      "verdict": "misreading",
      "by": "human",
      "why": "A decorative divider; WCAG 1.4.11 exempts it.",
      "at": "2026-11-18"
    }
  },
  "misses": [
    { "rule": "contrast-text", "what": "`link-primary` on `layer-01` isn't checked", "by": "agent", "at": "2026-11-18" }
  ]
}
```

Not every finding of a big system is reviewed: each check's sample is its
first 20 findings on that system, in key order, so it stays the same from run
to run.

## Cross-checks with other tools

Verdicts come from our own review, so DTsanity is also compared with sources
we didn't write. Each check runs only when asked (commands in
[development.md](../docs/development.md#the-cross-checks)), on the sample
sets, and is run before each release. A difference isn't a score: one side is
wrong, and the standard or the system's own data decides which. What a
difference teaches goes through the rules below like any misreading.

### Format, type and value: Terrazzo

The format, type and value checks are read against an independent tool: `npm run crosscheck` runs
[Terrazzo](https://terrazzo.app)'s DTCG parser and its recommended lint rules
(plus `required-type`) on every sample set and matches both tools' findings
token by token (`crosscheck.md`, `crosscheck.json`). A difference isn't a
score: one of the two is wrong, and the standard decides which.

It compares what one file says. Terrazzo reads the files one at a time, so its
findings on a token whose value holds a reference are set aside (unresolved,
it reads `{a.b}` as the value), and so are DTsanity's on the same tokens.
Contrast, tiers, scales and references have no counterpart there.

First run (2026-12-06, build 7bdf5ae, Terrazzo 2.11):

- **Terrazzo flags no token DTsanity misses.** It and DTsanity agree on 8,118
  tokens, mostly CSS-string colors and dimensions and missing types.
- **Six sets give Terrazzo no DTCG tokens to read** (Atlassian, Backpack,
  Paste, PatternFly, SAP Horizon, Spectrum: Style Dictionary or Tokens Studio
  formats, which DTsanity reads as legacy). Carbon's values are cross-file
  `$ref`s, all set aside.
- **Only DTsanity flags 565 tokens** (1,465 findings, counted below).
  Checked against the 2025.10 reports:
  - unknown `$type` (438): “every design token MUST use one of these types”
    (Format §8). Terrazzo doesn't check type names.
  - `em` units and 3-digit `hex` (3): the reports allow only `px` and `rem`
    (§8.2) and a 6-digit hex (Color §4.1). Terrazzo accepts both.
  - a CSS font stack in one string (4, Primer): a string is a single font
    name (§8.3).
  - CSS-string colors in Primer's dark overrides (6): DTsanity reads
    `org.primer.overrides` as the dark theme; Terrazzo doesn't read it.
  - keys without `$` beside `$value` (984 token-has-children, 30
    legacy-property): a token with child tokens or groups is an error (§6.1),
    so DTsanity is right where the key holds an object. Most of these hold a
    plain value (`"private": true`, `"unit": "px"`), which the reports don't
    cover; DTsanity's message calls them child tokens, which overstates it.
    Listed under [still open](decisions.md#still-open).

### The color math: culori, apca-w3 and DaltonLens

`npm run crosscheck:color` measures every pair and status-color group DTsanity
checks again, in every theme and vision type, from the colors as written:
culori maps them into sRGB, blends translucent colors and measures WCAG;
apca-w3, APCA's reference code, measures APCA; DaltonLens simulates color
blindness with Machado's model (the one DTsanity uses) and with Brettel's.
culori's own color-blindness filters aren't used: they apply Machado's
matrices to gamma-encoded values, where the model is defined on linear RGB.

First run (2026-12-06, legacy formats accepted, WCAG and APCA on):

- **29,425 pair checks and 2,935 group checks, no verdict differs.** The
  largest differences are WCAG 0.0009 and APCA Lc 0.008.
- **Machado in DaltonLens:** 62 of 19,416 verdicts differ, all with both
  values on the threshold (DaltonLens rounds colors to 8 bits).
- **Brettel 1997 instead of Machado** changes 91 of DTsanity's 719
  color-blindness findings (by pair or group and deficiency): 66 wouldn't be
  reported, 25 others would; tritanopia and protanopia most. The math is right;
  which findings are robust depends on the model. Listed under
  [still open](decisions.md#still-open).

### References, theme by theme: Style Dictionary

`npm run crosscheck:references` gives each theme's files, in DTsanity's order,
to Style Dictionary and matches broken and circular references by token.

First run: 28 of 64 themes compared (36 are Tokens Studio sets inside one
file, or Theo or Spectrum formats, which Style Dictionary doesn't read).

- **No reference only DTsanity reports.** 156 both report; for 179 more,
  Style Dictionary names every token along a broken chain and DTsanity the
  one whose reference is missing.
- **4 only Style Dictionary reports**, all in Equinor, and **3,594 tokens
  defined twice within a theme** (Equinor, PatternFly, Primer). Both come from
  which files DTsanity puts in a theme. Listed under
  [still open](decisions.md#still-open).

### The pairs systems declare

`npm run crosscheck:declared` takes the contrast pairs a system tests itself,
with the ratio each must reach (`declared/<set>.json`, each with its source):
Primer's CI contrast test at the sample's version (186 pairs in 5 themes) and
the pairings Paste writes beside its tokens, at the levels its theme test
requires (3 tested themes). It measures what reviewing findings can't: what
DTsanity misses.

First run:

- **Recall is low.** DTsanity checks 215 of Primer's 930 declared pairs by
  theme (23%) and 1 of Paste's 478. It misses the basic ones: text on the
  page's other surfaces (`fgColor-muted` on `bgColor-default`, Paste's text on
  every background it lists). DTsanity pairs a text token with the background
  of the same name, and components' own parts.
- **The measurement holds.** Paste: all 478 reach their ratio by DTsanity's
  measurement. Primer: 899 of 930. Of the 31 below, 29 are in dark-dimmed,
  where DTsanity is right (`#478be6` on `#212830` is 4.32:1) and Primer's later
  config no longer requires them; 2 are the open alpha misreading (Primer
  writes a translucent hover's alpha beside `$value`).
- **Pairs the systems don't declare.** 24 of DTsanity's 25 Paste pairs aren't
  among Paste's pairings; 4 of them are reported as contrast findings:
  `color-text-destructive*` on `color-background-destructive*`, red text
  meant for light surfaces, paired with the red fill. Paste declares a
  pairing on every color token, so these are misreadings. Listed under
  [still open](decisions.md#still-open).

After [pairing by surfaces and intensity](decisions.md#5-text-sits-on-the-pages-surfaces-and-intensity-words-say-which)
(2026-12-06): Primer 495 of 930 (53%), Paste 4 of 478; no Primer pair DTsanity
reports is outside Primer's list; 2 of the Paste misreadings remain. The color
cross-check then: 32,000 pair checks, still no verdict differs; Brettel changes
93 of 723 color-blindness findings.

## The score

For each check:

- **Precision**: right ÷ (right + misreading), per design system, then
  averaged, so each system counts once whatever its size.
- **Systems**: how many systems have a decided verdict for it.
- **Contested**: the share reviewed as depends. A high share means the check is
  a convention, not a rule.
- **Misses**: real problems it didn't flag. Recorded, but they don't lower the
  grade: a check that says less and is right is doing its job.

| Grade | Needs |
|---|---|
| Stable | 6+ systems, 95%+ precision, 100+ reviewed, 30%+ of them by a person, no open misses |
| Beta | 3+ systems, 80%+ precision, 30+ reviewed |
| Experimental | anything less |

What a grade changes:

- **Stable**: reports at its full level and counts toward “findings remain”.
- **Beta**: reports as it does now; its findings say it is still maturing.
- **Experimental**: listed, not counted; it never fails a run.
- **A regression** (a finding reviewed as right is gone) blocks the change
  until it is reviewed.
- **Contested over 30%**: the check moves to advice, or gets a clearer
  “decline if”.

## When a rule or exception is added

A misreading is first fixed by sharpening a rule, not by adding one. A new
rule or exception is added only when:

1. **the standard makes the distinction** (WCAG exempts disabled and decorative
   parts), or it is **a meaning seen in two or more independent systems**,
   stated as a meaning: names are its evidence, not the rule;
2. **sharpening an existing rule was tried** and couldn't do it without losing
   right findings;
3. **it raises precision on every system together** and loses no finding
   reviewed as right anywhere;
4. **it is written down**: the systems it comes from, the numbers before and
   after, and what it gives up.

A convention that only one system has is that system's to declare (declining
a finding with its reason, or a setting of its own), not a DTsanity rule. When
a check can't reach high precision, it is narrowed to the cases it is sure of,
or turned off by default, instead of patched.

The report also counts DTsanity's checks against the systems it covers: that
count should flatten as systems are added. If it keeps rising, DTsanity is
memorizing systems instead of understanding them.
