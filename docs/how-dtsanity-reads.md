# How DTsanity reads a token system

This is the reasoning DTsanity follows when it is given a set of design token
files: what it decides at each step, from what evidence, and where that
decision lives in the code. It is written for anyone who wants to understand
a finding, disagree with one, or adapt DTsanity to their own system. DTsanity
is open source: change what doesn't fit you.

Three ideas run through every step:

- **Precision over coverage.** DTsanity doesn't try to find every issue. It
  tries to report only what it can stand behind. Where the files don't say
  enough, it says nothing rather than guess.
- **Names state intent; what tokens do confirms it.** A group, file or folder
  name says what a token is meant to be. Its value and references say what it
  does. Where the two disagree, DTsanity reports the disagreement, with its
  reason, and doesn't silently pick one.
- **Findings are flags.** Your design system's rules come first. A finding is
  closed when its check passes, or when you decline it with your reason.

How these rules were reached, and on which design systems they were tested, is
in [the maturity record](../corpus/README.md) and [its decisions](../corpus/decisions.md).

## The path, step by step

```mermaid
flowchart TD
  A[Files: .json, .json5, .jsonc] --> B{Readable JSON?}
  B -- no --> B1[Finding: unreadable file]
  B -- yes --> C{What kind of file?}
  C -- "$themes, $metadata, resolver, dtsanity.config.json" --> C1[Describes the set: read, not checked as tokens]
  C -- "$value somewhere" --> D[DTCG]
  C -- "value without $" --> E{Legacy formats on?}
  E -- yes --> E1[Convert Tokens Studio / Style Dictionary to DTCG]
  E -- no --> E2[Finding: legacy format, not read]
  D --> F[Themes]
  E1 --> F
  F --> G[Model: references, types, modes, per theme]
  G --> H[Format checks: DTCG 2025.10]
  G --> I[Tiers: base, semantic, component]
  I --> J[Color scales]
  I --> K[Pairs: foreground on background]
  K --> L{Evidence they're seen together?}
  L -- no --> L1[Not checked]
  L -- yes --> M{Exempt? disabled, subtle or decorative line}
  M -- yes --> M1[Low contrast, exempt: a warning]
  M -- no --> N[Contrast and color vision, every theme]
  I --> O[Status siblings: told apart in every vision]
  I --> P[Typography styles]
  H & J & N & O & P --> Q[Severity policy: alert, warning, info or off]
  Q --> R[Findings and the findings report]
```

### 1. Reading the files

Every file is parsed by a lossless parser that keeps key order and formatting,
so a fix changes only the lines it is about. JSON5 and JSONC are read when the
file is named so, or when strict JSON fails. A file that can't be read at all
is a finding of its own.

Some files describe the set rather than hold tokens, and are read but not
checked as tokens: Tokens Studio's `$themes.json` and `$metadata.json`, a DTCG
resolver (`*.resolver.json`, or any file with a `resolutionOrder`), and
DTsanity's own `dtsanity.config.json`.

*Code: `src/io/load.ts`, `src/json/cst.ts`, `src/model/format.ts`.*

### 2. Telling the format

- **DTCG**: the file has `$value` somewhere.
- **Legacy** (Tokens Studio, Style Dictionary v3): it has `value` (without the
  `$`) on a non-object.
- **No tokens**: neither.

Legacy files are read only when “Accept legacy formats” is on. They are
converted to DTCG in place: `value` → `$value`, `type` → `$type`, and
`description` or `comment` → `$description`. Anything DTCG has no place for is
kept under `$extensions.com.dtsanity.legacy`, and written back when exported.
A legacy token's own description (a Figma export's `attributes.description`)
is read as its description. A legacy token with no type is read as a color only
when its value can be nothing else: hex, or a whole CSS color function such as
`rgba(2, 99, 224, 0.7)`.

**Colors written as a formula** over other tokens, such as
`hsla({brand.h}, {brand.s}, {brand.l} - 5%, 1)`, are calculated under the same
setting, so their pairs are checked like any other:

1. Each reference is followed to the value it holds, through as many tokens as
   it takes. One that leads nowhere, or back to itself, ends it.
2. Sums are worked out: `+ - * /` and parentheses, on numbers of one unit.
3. The result is read as a CSS color: `rgb()` and `hsl()` with their parts as
   formulas, any CSS color function whose references give plain values, and
   `oklch(from {color} l c h / 0.5)` where only the alpha is new. Values out of
   range are clamped, as CSS does.
4. Anything else stays text: DTsanity never guesses a color.

DTCG has no formulas, so the finding on the value stays. A calculated color
holds no value of its own and points at no token, so it isn't a step of a
scale, and the tier checks count it neither as hard-coded nor as a reference.

**Tokens Studio color modifiers** (`$extensions["studio.tokens"].modify`) are
applied under the same setting, the way Tokens Studio's own transform does:
`alpha` sets the opacity, `mix` blends another color in, `lighten` and `darken`
move the color toward white or black, in the color space the modifier names.
References in the amount and the mixed color are followed. A token pointing at
a modified one gets the modified color. A modifier that can't be told is left
out and the color read as written.

*Code: `src/model/format.ts`, `src/legacy/`, `src/color/computed.ts`,
`src/color/modify.ts`.*

### 3. Finding the themes

A theme is one version of the set (light, dark, a brand, high contrast),
checked on its own over the shared files. DTsanity takes the first source that
gives themes, in this order:

1. **A DTCG resolver**: one theme per combination of its modifiers' contexts;
   later files in `resolutionOrder` override earlier ones.
2. **Tokens Studio `$themes`**: each theme combined with the first theme of
   every other group (one size, one typeface, one color scheme…).
3. **File names**: `light`, `dark`, `dim`, `night`, `day`, `high-contrast`, `hc`
   in a file name. Files without a theme word are shared by every theme. A
   theme file whose name extends another's (`dark.dimmed` on `dark`) builds
   on it.
4. **Files that define nearly the same tokens** (80% or more, at least 10):
   alternatives of one set, one theme each (`brand`, `brand_dark`).
5. **Per-mode values in `$extensions`** (`mode`, or `<vendor>.modes`).

A theme named high or increased contrast (`hc`, `hcb`, `hcw` too) is checked at
the stricter contrast level, AAA or Lc 75. You can change any of this on the Themes page.

*Code: `src/themes/detect.ts`. Tunable: `THEME_WORD`, `HIGH_CONTRAST`,
`SAME_TOKENS`, `MIN_TOKENS`.*

### 4. Building the model

For each theme: every token's path, its `$type` (its own, inherited from a
group, or taken from what it points at), its references (`{a.b}` and `$ref`
pointers), `$extends`, and its value in that theme with every reference
resolved. References and types are what most later steps stand on.

*Code: `src/model/build.ts`, `src/model/modes.ts`.*

### 5. Format checks

The DTCG 2025.10 rules: structure, names, types, values, references and
metadata. These are **required**: they come from the standard, and a file that
breaks them is one other tools may not read. Where the right fix is certain, a
one-click fix is offered.

*Code: `src/validate/`, the list in `src/policy/rules.ts`.*

### 6. Reading tiers

Every token is read as **base** (raw values, a palette), **semantic** (what a
value is for) or **component** (one component's use of it), from two signals
that check each other:

- **Names state intent.** A tier word in the token's top groups, then its file
  name, then its folders, nearest first: `primitives`, `base`, `core`,
  `palette`… (base), `semantic`, `system`, `functional`… (semantic),
  `components`… (component). The token's own leaf name doesn't count.
- **Behavior is the default.** A raw value reads as base, a reference as
  semantic, a component word in the name (`button`, `card`…) as component.

A clear name decides. Behavior decides only where no name says anything;
where the word means different tiers in different systems (`alias`, `global`,
`core`: the whole group's behavior settles it); or where a base-named file
holds two tiers (one group pointing at another). When a clearly named group is
contradicted by its tokens as a whole, DTsanity asks once
(`tier-name-mismatch`) instead of overriding the name. Every tier shown says
why it was read so.

A color token's name is also read against its value (`tier-color-name`): one
named for a color ("red") whose value is clearly another (a blue) is a finding.
Only plain color words count, and each covers a wide range of OKLCH hues, so a
blue that leans to violet is still a blue. Left out: near-grays, names that only
go with a color ("on-red"), a scale that bends step by step (a dark yellow
toward brown), and themes made for color blindness, which swap hues on
purpose. The files can't show whether the name or the value is the mistake.

Then the reference rules: base tokens hold values; semantic tokens point at
base or semantic ones; component tokens at semantic or base ones.

*Code: `src/model/tiers.ts`, `src/validate/hue.ts`. Tunable: `HUES`, `MARGIN`, `BASE`, `SEMANTIC`, `COMPONENT_GROUP`,
`COMPONENTS`, `AMBIGUOUS`.*

### 7. Color scales

A base color with a literal value belongs to the palette of its parent group:
`color.blue.500` is step `500` of `color.blue`. Groups that read as semantic by
name (`bg`, `text`, `status`…) are left out, and so are state steps
(`500-hover`). Colors whose names follow no scale form one only if they look
like a ramp: lightness moving one way and hues within 60° of each other. Each
scale is checked in OKLCH:

| Check | Flagged when |
|---|---|
| Inversion | lightness doesn't move one way across the steps |
| Near duplicate | neighbours closer than 0.02 in OKLab (and not just different opacities) |
| Hue drift | hue wanders more than 30° (colors with chroma above 0.04) |
| Uneven lightness, missing steps, unordered | gaps or step names that don't follow the scale |
| Gamut | colors outside sRGB (or P3, as set) |

Scale findings are design observations, mostly **advice**.

*Code: `src/palette/detect.ts`, `src/palette/checks.ts`. Tunable:
`SEMANTIC_NAMES`, `STATE_STEP`, `MAX_HUE_SPREAD`, `NEAR_DUPLICATE`, `HUE_DRIFT`,
`CHROMATIC`, `L_EPS`.*

### 8. Pairs: what sits on what

Contrast needs two colors seen together, and token files rarely say which.
DTsanity infers pairs from names, then keeps only those the system gives
evidence for.

**From names.** A name is read as words. Its last role word gives its role:
a background (`bg`, `background`, `surface`, `fill`, `canvas`, `container`…) or
a foreground (`text`, `fg`, `content`, `label`, `link`, `on`… for text; `icon`,
`border`, `outline`, `stroke`, `divider`… for UI parts). The other words are
its modifiers. A foreground pairs with the backgrounds that share its
modifiers (`text.danger` with `bg.danger`); with none, with the default
background. A border pairs with the default backgrounds, around its shape,
never with the fill inside it (WCAG 1.4.11). `on-primary` pairs with
`primary`, and so do `primary-foreground` and `primary.contrastText`. Words
like `color`, `default`, `theme` are ignored.

**Inverted text.** Light text for strong fills in a light theme (and dark
text for light fills in a dark one) isn't meant for the page, so it is never
tried on it. DTsanity concludes this only from words that say inversion
outright: `inverse`, `inverted`, `reversed`, `knockout`. Such text pairs with
the inverse background; without one, it isn't checked. Words for strength or
look, such as `emphasis`, `strong`, `contrast` or `white`, don't suggest
inversion and change nothing here, and `negative` is read as a status. An
inverse *border* isn't paired: it can edge an inverse surface or be the page's
strongest border.

**From your own list.** Names can't say everything. Pairs listed under `pairs`
in the configuration file are checked whatever their tokens are called, and a
listed foreground whose name matches no background isn't tried on the page:

```json
{
  "pairs": [
    { "foreground": "text.negative", "background": ["background.brand", "background.promo"] },
    { "foreground": "icon.quiet", "background": "background.brand", "use": "ui" }
  ]
}
```

The list can also be a JSON file of its own, with only `pairs` in it, loaded
with the tokens or kept in the folder the offline check reads. A pair that
names a token the files don't have is a finding (`pair-not-found`).

**Then evidence.** A pair is checked only where the system shows it is seen
together:

- A token whose **description** puts it on a surface (“text on subtle accent
  backgrounds”, “on a dark background”, “on layer 01”) pairs only with
  backgrounds of that surface. With none of them, it isn't checked.
- A pair it finds is taken as in use, and measured in every theme. A
  foreground **the same color as its background**, or **fully transparent**
  there, is 1:1 and fails.
- Two tokens **the same color in every theme** share a role (a text color and
  a surface color of one name, or a marker set to the page's color to hide
  it): they aren't used together, so no pair is guessed. A foreground
  transparent in every theme is no foreground at all, so it isn't paired either.
- A **fully transparent border** draws no edge in that theme (a borderless
  button), so it isn't measured there.
- A **fully transparent** background shows what is under it: the page
  background, as for a translucent one below. Not when its name says it is
  for inverse surfaces, or its description puts it on a surface the page
  isn't: what is under it then isn't in the files, so it isn't paired.
- A foreground named for a component, with no background of its own name,
  sits on that component's own background where there is one, not on the
  page.
- A **translucent** background is blended over what is under it first, as a
  screen shows it: the page background, or, for a component nested in another
  (`buttonCounter` in `button`), its parent's background of the same variant
  and state.
- Where a set has **no plain page background**, or it isn't opaque in a theme,
  the plainest opaque surface stands for it: one whose name has only words for a
  page (`background.1`, `bg.body`, `canvas`, `elevation.surface`), its set's
  prefix and its theme (`canvas.day` under `button.day.background`, never under
  a `night` one). The report names the surface. With none in the files, the pair
  isn't measured: a see-through background is never taken as solid.
- Most sets have **several page surfaces** in a theme, for elevation and
  emphasis (`surface.raised`, `background.subtle`, `bg.alt`, `overlay`), and
  nothing says which one a see-through background is on. So it is measured over
  each of them, and the one where the pair holds least is reported by name. When
  its description names the surface, only that one counts. Never counted: a
  status, brand, component, inverse or see-through surface, a backdrop, and one
  too far from the page's color to be its elevation (1.6:1, or 1.2:1 when named
  strong or emphasis).

**Exempt pairs.** A disabled or inactive state, or a line named subtle, muted,
faint or decorative (a divider, a separator), is reported as “Low contrast,
exempt”, a warning by default: WCAG doesn't require contrast of them, but
people still need to see that they are there.

**Levels.** The contrast choice sets a method and the level every theme must
meet; a theme can be raised to the stricter level (AAA or Lc 75) on its own
(high-contrast themes are), never lowered:

| Choice | Text | UI parts and borders |
|---|---|---|
| WCAG 2.2 AA | 4.5:1 | 3:1 |
| WCAG 2.2 AAA | 7:1 | 3:1 (WCAG has no AAA for them) |
| APCA Lc 60 | Lc 60 | Lc 45 |
| APCA Lc 75 | Lc 75 | Lc 60 |

APCA has no AA or AAA; its two choices are named by the text level they ask.
In a configuration file the choice is `"contrast"` (`"wcag"` or `"apca"`) and
`"contrastLevel"`: `"AA"`, `"AAA"`, `"Lc 60"` or `"Lc 75"`.
With WCAG, each pair also shows the level it reaches (AAA, AA or below AA),
for information: text is taken as normal size, since token files don't say.

APCA is the method proposed for WCAG 3, not yet a standard, so with APCA
selected contrast findings are advice. You can add, remove or retype any pair
in the app.

*Code: `src/semantic/pairs.ts`, `src/state/pairs.ts`, `src/contrast/levels.ts`.
Tunable: `BG`, `TEXT`, `UI`, `EDGE`, `NOISE`, `INVERSE`, `STATES`, `INACTIVE`,
`LOW_EMPHASIS`, `describedSurface`.*

### 9. Color vision

Every pair is also measured as people with protanopia, deuteranopia and
tritanopia see it (Machado, Oliveira & Fernandes 2009, at full severity, so a
pair that passes here passes milder forms too) and with achromatopsia
(luminance only). A pair that passes with typical vision but not under a
simulation is `cvd-pair`. The report gives the simulated contrast with
each deficiency. A pair that already fails with typical vision stays one
contrast finding, which also says how low its simulated contrast falls, where
that is at least 5% lower or the theme passes otherwise.

**Status siblings**: tokens whose names differ only in a status word (`danger`,
`error`, `warning`, `caution`, `success`, `info`…) must stay told apart: their
two closest members must differ by at least 0.1 in OKLab under every vision
type (`cvd-siblings`).

*Code: `src/color/cvd.ts`, `src/semantic/siblings.ts`. Tunable: `STATUS`, and
the distance in settings (`cvdDistance`).*

### 10. Typography

Typography styles are read by DTCG's composite keys (`fontFamily`,
`fontSize`, `lineHeight`…), never by name. Across a range of styles, in each
theme: styles that look the same (`type-same`), neighbouring sizes closer
than 1.1× with the same family and weight (`type-close`), text below 12px
(`type-small`, at a 16px root), and a font stack with no generic fallback
(`font-fallback`).

*Code: `src/semantic/typography.ts`. Tunable: `MIN_PX`, `MIN_STEP`, `ROOT_PX`,
`ALWAYS` (`src/fonts/resolve.ts`).*

### 11. Severity

Each check reports at a level: **alert** (breaks the DTCG format, or fails
contrast for text or with color blindness; an alert, not an error, as DTsanity flags what it reads and
can't know every use), **warning** (valid but likely wrong, or another
accessibility failure) or **info** (listed apart, not counted). Each check
also says what it stands on: **required** (a standard: DTCG, WCAG, JSON) or
**advice** (a convention). Text and icon contrast say **required if used
together**: WCAG requires the ratio, but the pairing is read from names. You can
change any check's level, or turn it off, on the What to check page (the cog) or
in the configuration file.

*Code: `src/policy/rules.ts` (every check, its level and fix), `src/policy/basis.ts`
(what it stands on), `src/policy/criteria.ts` (problem, done when, decline if).*

### 12. The findings report

“Copy as prompt” turns every remaining finding into one report for an AI
assistant, your own tooling or a ticket. It opens by saying the findings are
flags and your system's rules prevail; each rule then gives what it stands on,
the problem, what must be true when it is done, and when it may be declined;
each finding its place and evidence. It never says how to fix: your system
decides that, and a fresh check confirms it.

Copied from the page, the report also covers what an agent can't know: the link
the files were read from, the ones changed on the page, and the settings the
command wouldn't use by itself. It asks the agent to find the files first, and to
check them before and after with DTsanity where it is installed.

*Code: `src/io/prompt.ts`, `src/policy/principles.ts`.*

### 13. Fixes, and checking their outcome

A fix is offered only where the right change is certain, and it changes how a
value is written, never what it means. On the command line, `fix` also checks the
outcome as a whole before it asks: every color is compared before and after, in
every theme, also those inside shadows, gradients and borders. If one it could
read comes out different, or can't be read anymore, it writes nothing and names
the color. It covers colors, not sizes or fonts, and not edits made on the page
or by an agent.

The originals are saved before anything is written, and `undo` puts them back. A
comparison judges two values by what they mean, so `320` rewritten as `320px`
is no change.

*Code: `src/cli/check.ts`, `src/cli/originals.ts`, `src/state/compare.ts`,
`src/state/changed.ts`.*

## Make it yours

### Without changing code: settings and the configuration file

The page keeps your preferences in your browser, except the checks' levels and
legacy formats, which start over on each load. The offline check reads the
settings from a file: `--config <file>`, or `dtsanity.config.json` in the
folder it checks. Keep it beside your tokens so everyone checks the same way.

On the page, “Save as config file” on What to check downloads the settings as
`dtsanity.config.json`. Loaded with the tokens, or added later, the page reads
it too: What to check takes the settings it states, before the token files are
read. A starting point is [dtsanity.config.example.json](../dtsanity.config.example.json).

| Setting | Values | Default | What it changes |
|---|---|---|---|
| `contrast` | `"wcag"` or `"apca"` | `"wcag"` | The contrast method (step 8) |
| `cvdDistance` | 0–1 | `0.1` | How far apart status siblings must be (step 9) |
| `acceptLegacy` | `true` / `false` | `false` on the page, `true` in the offline check | Read Tokens Studio and Style Dictionary files (step 2) |
| `gamut` | `"srgb"` or `"p3"` | `"srgb"` | The gamut colors are checked against (step 7) |
| `colorFormat` | `"oklch"`, `"hex"`, `"rgb"` | `"oklch"` | How colors are written on screen |
| `fixedColors` | `{ "<name>": "<CSS color>" }` | none | Colors that must stay part of the system, such as a brand color. One that no token holding values has, in any theme, is a finding (`tier-fixed-color`). It may move to another step or name. Pairs and scales that use it are checked as any other. These stay with the file: the page doesn't keep them in your browser |
| `pairs` | `[{ "foreground": "<token>", "background": "<token>" or ["<token>", …], "use": "text" or "ui" }]` | none | Foregrounds and backgrounds used together whatever their names say (step 8). `use` is optional: without it, the name decides. These stay with the file too |
| `policy` | `{ "<check>": "alert" \| "warning" \| "info" \| "off" }` (`"error"`, from earlier versions, is read as `"alert"`) | each check's own level | Severity (step 11); check names are in `src/policy/rules.ts` |

```bash
dtsanity path/to/tokens --config dtsanity.config.json
```

### With a fork: vocabularies and thresholds

Every word list and threshold named under “Tunable” above is a constant at the
top of its file. To adapt DTsanity to a system with its own vocabulary (other
role words, other tier names, other status words), change them there, then:

```bash
npm test                 # the behavior tests, including the reviewed misreadings
npm run corpus -- --check   # every sample system again; fails if a finding reviewed as right is lost
```

### Teaching it your system

To make DTsanity better for systems like yours, and for everyone: add your
token files as a sample, review the findings it gives
([corpus/REVIEWING.md](../corpus/REVIEWING.md)), and propose changes as general
rules that hold across systems ([corpus/README.md](../corpus/README.md)). A
convention only your system has belongs in your configuration, not in
DTsanity's rules.
