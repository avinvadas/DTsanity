# DTsanity features in detail

## Load

- Choose files, drop them anywhere on the page, or paste a link to a public GitHub or GitLab repository, or to a folder or file in it: your browser reads its token files directly from there. In a whole repository, builds, tests and examples are left out.
- Drop or choose a whole folder: every token file in it and its subfolders loads under its path (`themes/white/theme.tokens.json`), so files with the same name in different folders stay apart. Package manifests, tool configs and `node_modules` are skipped.
- Files are read as they are: JSON, and JSON5 or JSONC (comments, unquoted keys, single quotes, trailing commas) for `.json5` and `.jsonc` files. Fixes are saved in the file's own syntax, keeping its comments. A `.json` file that isn't strict JSON is still read, with a warning that most JSON tools can't.
- Load several files together, such as primitives, semantic and components; references resolve across them.
- The file button in every view shows how many files are loaded. **Reload files** reads them again after you edit them elsewhere; **Add more files** opens a dialog to add or remove files without leaving the view (Cancel puts everything back).

## Check the DTCG format

- Rules from the DTCG spec (2025.10): structure, names, types, values, references (aliases and `$ref` pointers, cycles, typos) and metadata.
- Most issues come with a suggested fix and a before/after preview. Apply fixes one at a time or a whole category at once; every change can be undone.
- **Unsupported formats**: a file that is neither DTCG nor a supported legacy format is flagged once, for the file, saying what stops it, when most of its tokens can't be read (values per mode inside `$value`, types or properties of its own, names that break references) or when it holds values but no tokens. Its tokens' own findings are still listed.
- Colors written as CSS strings (`"#0c1927"`), an older form, are reported as legacy values. With legacy formats on they are read as colors (palettes, contrast, color blindness), as legacy files are, in a legacy file also without a type when nothing else could be meant (hex, `rgba(…)`); with them off they are left out, and the base tier says how many and why.
- **Legacy formats** (optional): Tokens Studio and Style Dictionary v3 files are converted to DTCG on load.
- **Colors written as formulas** over other tokens (`hsla({brand.h}, {brand.s}, {brand.l} - 5%, 1)`) are calculated with legacy formats on, so their contrast and color blindness are checked. DTCG has no formulas, so each is still reported. The report names the tokens each failing color is calculated from.
- **Tokens Studio color modifiers** (`alpha`, `mix`, `lighten`, `darken`, kept beside the value) are applied with legacy formats on, as Tokens Studio's own build does: text at 30% opacity is checked at 30%. The report and a pair's menu name the modifier.

## Tiers

- Every token is read as **base** (raw values such as `color.blue.500`), **semantic** (what a value is for, such as `color.text.danger`) or **component** (one component's use, such as `button.primary.bg`).
- The tier comes from two signals that check each other. **Names** state the system's intent: a group, file or folder named `primitives`, `semantic`, `components`… (the nearest one counts; a token's own name states nothing). **Behavior** says what the token does: a raw value reads as base, a reference as semantic, a component or pattern in its name as component.
  - A clear name decides; where the token does otherwise, that's the finding (a base token that points elsewhere, a semantic one with a raw value).
  - Behavior decides alone where no name says anything; where the word means different tiers in different systems (`aliases`, `global`, `core`), where it picks the meaning by what the whole group does; and where a file or folder named as the base tier holds a group that points at another of its groups.
  - A clearly named group that its tokens contradict as a whole (a semantic group of raw values the rest points at) keeps its name and gets one question instead of a finding per token.
  - Each tier finding, and each tier tag's tooltip, says why the token was read so.
- Tab names follow the words your files use.
- Rules: base tokens hold values; semantic tokens point at base or semantic tokens; component tokens point at semantic or base tokens.
- A token named for one color (“red”) whose value is clearly another (a blue) is a warning. Near-grays, names that only go with a color (“on-red”) and themes made for color blindness are left out.

## Base tier: color scales

- Base colors shown as ordered palettes on a shared step grid. Palettes with named steps (light, base, dark) are placed by lightness.
- Scale checks: lightness inversions, near-duplicate steps, hue drift, uneven lightness gaps, missing steps, and colors outside the target gamut (sRGB or Display P3). Colors shown as OKLCH, hex or RGB.
- Contrast per scale against a light and a dark end, the passing range, and the step distance at which any two colors pass.
- **Curve editor**: reshape a palette's lightness, chroma and hue around an anchor color, with presets (linear, eased, chroma bell, hue shift, contrast-targeted lightness). Results are previewed with their contrast and the semantic tokens they affect, and can be applied to other palettes in one undoable step.
- Colors outside any scale are grouped as the file groups them: series in one row, singles in their own.

## Semantic and component tiers: pairs

- Foreground and background pairs found by name (`text`, `icon`, `border`, `on-*` with `bg`, `surface`, `container`…), checked in every theme: text against AA, AAA or APCA text levels; icons and borders against the UI level.
- Tokens used together that their names don't couple can be listed in the configuration file (`pairs`), or in a JSON file of their own loaded with the tokens. Each is checked as listed.
- A pair is checked only where the system shows it is seen together. A token whose description puts it on a surface (“text on subtle accent backgrounds”, “on layer 01”) is paired only with backgrounds of that surface, or not at all. Every pair found is taken as in use and measured in every theme: a foreground the same color as its background, or fully transparent, there fails at 1:1. Two tokens the same color in every theme share a role and aren't paired. A transparent border draws no edge, so it isn't measured in that theme. A transparent or translucent background is measured over the page and its elevated or emphasized surfaces, and reported on the one where it holds least, unless its name or description puts it on another surface the files don't give; then it isn't paired.
- Disabled and inactive states, and lines named subtle, muted or decorative (dividers, separators), are reported as “Low contrast, exempt”, a warning by default: WCAG asks no contrast of them, but people still need to see that they are there. A pair that passes with typical vision but not with a color-vision deficiency is an alert by default. Either level can be changed in What to check. How these were decided, and on which design systems, is in [corpus/decisions.md](../corpus/decisions.md).
- Borders are drawn as a line around the background; text as "Aa"; icons as a mark.
- The column of token names can be made wider or narrower: drag its right edge, or use the arrow keys on its grip. Double-click fits the names again. A name that doesn't fit is shortened at its start.
- **Re-alias** any token to another existing one, theme by theme, without editing values.
- The component tier is grouped by component, with search and expand/collapse all.
- Typography styles are listed by hierarchy: display, headings (h1 before h2), titles, subtitles, body, labels, captions, then code. Each family (`body`, `body.short`) stays together and runs from its largest step to its smallest, by its size word (`2xl` … `xs`), heading level or numbered step, or else by font size.
- Each style is shown in its own typeface when your browser has it, or else in the next one its tokens name, or the same kind of typeface (sans-serif, serif or monospace) when they name none. Color pairs are shown in the typeface of the set's body text, by the same rules, and a component's pairs in the typeface that component gives the text (`card.text.title` in that of `card.typography.title`). A line above the samples says which typefaces are missing. If a missing one is in the public online library at fonts.bunny.net, you can load it with one click, without installing it. Your browser then asks for it by name; nothing else is sent. The page `dtsanity compare` opens makes no requests, so it shows what your browser has.
- The menu of a raw value starts with the two base tokens **closest to it**, above a line: for colors by hue and lightness, and also for sizes, weights and spacing. A color is offered only within 15° of the value's hue and 7 of its lightness (OKLCH), and about as strong; with none that near, the menu shows just the full list. The same goes for numbers: sizes and line heights less than 10% apart, weights at most 50 apart, letter spacing at most 0.2px. For a color in a pair, the one that passes contrast and color blindness comes first.

## Color blindness

- Every pair shown as seen with typical vision and with protanopia, deuteranopia, tritanopia and achromatopsia (Machado 2009 at full severity).
- Status colors that must stay apart (danger, warning, success, info…) are checked for a minimum difference under each vision type.

## Themes

- Light, dark or brand variants read from a DTCG resolver file (`*.resolver.json`: one theme per combination of its modifiers' contexts, reading its sets and contexts in `resolutionOrder`), Tokens Studio `$themes`, file names (`semantic.light.json` + `semantic.dark.json`), or per-mode values in `$extensions`, and editable in a files × themes matrix. Each theme is checked on its own.
- One contrast choice sets the method and the level every theme must meet: **WCAG 2.2 AA** (4.5:1 text, 3:1 UI), **WCAG 2.2 AAA** (7:1 text; UI stays 3:1, as WCAG has no stricter level), **APCA Lc 60** (Lc 60 text, Lc 45 UI) or **APCA Lc 75** (Lc 75 text, Lc 60 UI). It is saved in `dtsanity.config.json` as `contrast` and `contrastLevel`, so the page and the offline check agree.
- A theme can be raised to the stricter level (AAA or Lc 75) on its own: themes named high or increased contrast (`hc`, `hcb` and `hcw` too) are; pick either in the themes table. With the choice at AAA or Lc 75 every theme already is, and the table says so. Results name the level they were measured against (“5.33 of 7 (AAA)”).
- With WCAG, each pair shows the level it reaches (AAA, AA or below AA), and the pairs page counts them, for information: only the chosen level counts as an issue. Text is taken as normal size, since token files don't say.
- Tokens Studio theme groups (Size, Color scheme…) combine: each theme is checked with the first theme of every other group, so it has a whole set to resolve against. The first theme is every group's first, named by all of them (`medium · Primary · Dark`); the table shows what each other theme is combined with.
- Theme, group and tier names show exactly as the files write them.
- `$ref` pointers (`#/gray/50/$value/components`) resolve against all of a theme's files together, as a resolver merges them; a value built from pointers is checked as it resolves. A file the resolver names that isn't loaded is reported.

## What to check

- Every check reports at a level: **alert** (breaks the DTCG format, or fails contrast for text or with color blindness), **warning** (valid but likely wrong, or another accessibility failure) or **info** (a suggestion, listed apart and not counted).
- The cog beside the appearance switch opens **What to check**, on desktop and on phones. Its sections follow the findings (Format, Tiers, Contrast, Color blindness, Color scales, Typography); each is collapsed, with a switch that turns all its checks off or back on, to work on one kind of finding at a time. Open a section for one line per check, with a switch to turn it off and its level. While it's open, a back arrow appears beside the cog; either one returns to where you were. Changes apply right away to every file and view, including the findings report, until the page is reloaded: each load starts with every check at its own level, unless a configuration file loaded with the tokens sets them. Reset to defaults, at the bottom, brings back the built-in levels.
- Alerts are red with a filled triangle, warnings yellow with an outlined one, info gray with a circled “i”. Each color passes WCAG AA (4.5:1) on every surface it sits on, in light and dark mode.

## What DTsanity fixes, and what it doesn't

Not every finding can be fixed for you, and DTsanity says which ones it fixes. Each check is labelled on the What to check page:

- **Auto-fix:** every finding comes with a one-click fix (empty groups, legacy values, non-text descriptions, turning on legacy support).
- **Fix when clear:** a fix when the right change is clear, such as a broken reference with one close match, a type that can be inferred from the value, or a name that can be cleaned up. Otherwise the change is yours.
- **Guided:** no automatic fix, but a tool here to work on it: re-alias a pair for contrast and color blindness, reshape a scale in the curve editor, add a file to a theme.
- **Report only:** found and explained, and listed in the findings report, but the change is yours, such as duplicate tokens, circular references, hard-coded values or type sizes.

In the Issues view, each category lists the issues DTsanity can fix in one click (Fixable here) before the ones that need a change from you (Needs your change); guided findings say which tool to use. The Issues summary says how many of the issues found can be fixed in one click, and `CHANGES.md` ends with what is still open. A test checks these labels against every sample set, so a label can't claim a fix the check doesn't offer.

## How DTsanity works

The principle: **DTsanity flags. Your design system decides.** Findings are flags to use where you work (with your AI assistant, your own tooling or a ticket), never instructions that override how your system is built. Your system's rules prevail: a finding is closed when its check passes on a fresh run, or when you decline it with your reason. Required findings come from a standard, advice from common conventions; each says what must be true, not how to get there. The page **How DTsanity works**, linked in the footer, says the same in the app. The text lives in `src/policy/principles.ts`, which the page and the findings report both read.

One-click fixes change the format, never the design:

- **Only when the answer is clear:** a broken reference only with one close match, a missing type only when the value gives it away, a rename only when the new name is free.
- **The DTCG spec decides what is right:** fixes bring files to the DTCG format (2025.10); no house style.
- **Nothing is lost:** properties DTCG has no place for move under `$extensions` and are written back on export to the original format.
- **The smallest edit:** only the lines a fix is about change; files without fixes download as loaded.
- **Shown first, and undoable:** every fix previews its change and can be undone. “Compare with original” shows the whole set before and after.
- **Design values are yours:** colors, sizes and token meaning are never changed for you; contrast, color blindness, scales and typography come with tools instead.

One fix goes a step further, and is kept because it is previewed and undoable: **Remove the empty group** (the one fix that deletes, for a group with nothing in it).

Two things are reported but never fixed for you, because only you know the answer: a size with no unit (0.75 may mean px or rem; only Tokens Studio files say which, px), and a reference where a value is expected (writing the value in its place would cut the link, and the token would stop following what it points at).

The findings report reports; the design system decides. It opens with a few lines for the person who reads it: how much was found, that nothing was changed, and that it can be handed to an AI agent as it is. Then it says its findings are flags, not instructions: where one conflicts with the system's own rules, the system prevails, and the finding is declined with that rule, a required one too, naming the standard it departs from (a file that can't be read is the exception). It never offers a fix, picks a token or points at a DTsanity screen. Its general rules: each finding gives the problem, the evidence and what must be true when it is done, and how to get there is the system's choice (at the source, when the files are generated); required findings are done when their check passes, and advice may be declined with the reason; keep names, structure and every resolved value no finding is about; add no finding of its own; report every finding by its number, done or declined and why.

## Compare with the original

- **Compare with original**, in the sidebar, puts a line across the view: the tokens as you loaded them to its left, as they are now to its right. Drag it, move it with the arrow keys, or choose Original, Split or Fixed. It works in the views that show colors and tokens, and stays as you go from one to the next; **Collapse compare view** closes it.
- Both sides have the same layout, so every color sits in the same place on each.
- Each view says how much of it changed, and **Show changes only** leaves out the rest: a pair or a scale with a change in it stays whole. Where nothing looks different, it says so: only how the values are written has changed. Removed tokens, which have no row, are listed beside it.
- In the original, colors written as a formula over other tokens are always calculated, so they can be seen beside the fixed ones. Where an original color can't be read, the comparison says how many and why.
- On a phone, one side shows at a time, with a list of what changed.

## Close the loop

- **Get fixed files**: one zip holding the whole set as you loaded it, every file under its own name and in its own format, plus `CHANGES.md` listing each change per file, the actions applied, and what is still open.
- **Copy as prompt** (and **Copy these as prompt** on each group): every remaining finding as one Markdown report for an AI assistant, a design system's own tooling or a ticket. Findings come by rule, required first, then advice. Each rule says once what it stands on (a DTCG section, a WCAG criterion, or a DTsanity convention), the problem, "done when" (a check any tool can run on the files) and, for advice, "decline if"; then its findings, numbered for the report, each with its place and evidence. A contrast finding gives the ratio and both colors in each theme it fails in, and the references each token follows to its value. Suggestions in a message ("did you mean") become evidence ("closest existing name"), and a type guessed from a value is left out, as DTCG 5.2.2 asks. Every group of findings without a one-click fix has its own button for just that group (each “need your change” group, contrast, color blindness, scale findings, typography alerts, unread files); single findings don't. Fixes apply to one token or a whole group.
- **With DTsanity installed**, the agent can check its own work: the prompt tells it to look for the installed command, run the report before and after its changes and tell you the result, and never to install anything itself. It also says where the files were read online, which ones you changed on the page, and any settings the command needs to check by the same rules. Without it, the prompt works on its own, and the agent says the result wasn't checked again.
- Unchanged files download byte for byte as loaded; edits change only the lines they touch.

## On the command line

- `dtsanity <folder>`, once installed from npm (`@avinvadas/dtsanity`), runs the same checks offline and starts with a summary: findings by part and rule, with their severity, how many have a safe fix, and the commands for what's next. Color at a terminal; plain words when piped to an agent, a file or CI.
- `dtsanity compare <folder>` opens the browser on the tokens before and after: as they were in the last git commit, or in another commit or folder (`--with`), beside how they are now. The page is a file on the computer that runs it; `--out` saves it without opening it. It is the page's own comparison ([Compare with the original](#compare-with-the-original)).
- `dtsanity compare <copy> --with <folder> --review` waits while a person goes through an agent's changes on that page: keep each one, put the original back or adjust it, theme by theme. “Hand back to agent” writes their version to the copy and prints what they kept, put back and changed, for the agent to read back to them. A change that causes new problems, or makes one worse, goes back to the agent first, twice at most; after that the page opens and marks them as new, beside the change that causes them. What was solved, is still open or was accepted is printed at the end, so the agent doesn't start another round over it. The original folder is never written to. While an agent waits, that button stands where **Copy all as prompt** otherwise is, with a count of what was kept, put back and changed; when no agent is waiting, **Copy all as prompt** is back. What is handed back changes only the lines the person changed, also in a Tokens Studio or Style Dictionary file. **Get fixed files** stays beside it throughout, to take the files out at any moment. A change that also reaches themes DTsanity can't show or check, such as ones written only inside the tokens, is said so on the page and in the terminal, with their names. Keeping the review running is the agent's job: if the command is cut off, it says so to the agent, and running it again carries on where the person was.
- `report [part]` prints the page's findings report, for every part or one (`format`, `tiers`, `contrast`, `vision`, `scales`, `typography`); `--json` gives each finding as data, `--summary` only the counts by rule, and `--rules` only the rules you name.
- `fix [part]` applies the page's safe fixes and writes only the files they change, after it has said what was found, what stays unfixed and what would be fixed (and shown it in the browser where a color can be read only after the fixes) and been told yes. `--yes` skips the question; without a terminal to ask at, `fix` writes only with it. Every color is compared before and after, also those inside shadows, gradients and borders: if one would come out different, `fix` writes nothing and names it. `--dry-run` writes nothing. It saves the original files on the computer before it writes. The findings report asks an AI agent for the same care: to work in a copy, show a change that alters a color's look, say in a few plain words what got better, worse and stays unfixed, end with one question that says what each answer does, and wait for approval before the real files change. When it would rewrite a Tokens Studio or Style Dictionary file in the DTCG format, the summary says so first.
- `undo` puts the files back as they were before the last fix, up to ten fixes back. A file edited since is never overwritten: `undo` stops and says which, and `--out` saves the originals to a new folder instead.
- Exit code 0 when nothing counted is found, 1 while findings remain, 2 when it can't run or finds no token files, so an agent or a script can check its own changes. [llms.txt](../public/llms.txt) tells AI agents how to use it.

## Privacy

- Your files' contents, what DTsanity finds in them and what you change are never uploaded, stored or sent anywhere.
- The build is a single self-contained `index.html`. All scripts and styles are inlined, and a Content Security Policy blocks loading anything the page doesn't name.
- Settings saved in your browser hold only preferences, never token data.
- The hosted site may count visits (pages opened, browser and device, country). Those counts never include file content, and nothing on the page is recorded. Swatches are drawn on `<canvas>`, and every area showing file content is marked to be left out of any analytics tool.
- **Full isolation**: clone the repository and run the strict build, which counts nothing and works offline from a file on disk.

All color math uses OKLCH, through [Color.js](https://colorjs.io/).
