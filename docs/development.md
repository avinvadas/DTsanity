# DTsanity development

## Project layout

Plain TypeScript with native custom elements, no framework. Vite is used only to build.

```
src/json/      lossless JSON parser/serializer (keeps key order and formatting byte-for-byte)
src/model/     token model: collection, $type inheritance, $extends, alias and $ref resolution, Tokens Studio sets
src/validate/  DTCG 2025.10 rules (structure, types, values, references, metadata) with suggested fixes
src/policy/    every check with its level, what it stands on, and the texts the page and the report share
src/legacy/    Tokens Studio / Style Dictionary v3 ↔ DTCG conversion
src/color/     Color.js bridge: DTCG colors, OKLCH analysis, display formats, gamut mapping, colors calculated from formulas and modifiers
src/palette/   base-tier palettes, step order and lightness placement, scale checks
src/semantic/  foreground/background pairs, re-aliasing, status-color siblings, typography styles
src/contrast/  WCAG 2.2 / APCA levels, pass ranges, step distance, cross-palette parity
src/curves/    curve model: monotone splines, anchor, presets, gamut fitting, contrast-targeted lightness, batch mapping
src/themes/    theme detection (file names, Tokens Studio $themes, $extensions modes) and the all-themes view
src/state/     store, settings, undoable edits and fixes, what changed since the original
src/io/        loading (file, drop, URL), export, the fixed-set zip with CHANGES.md, the findings report, the page `compare` writes
src/cli/       the command line: summary, report, fix, undo, compare
src/ui/        custom elements
tests/         Vitest suites and fixture token files
tests/loops/   Live tests of the agentic workflows, with a real agent and a person
```

The diagrams in [agent-workflows.md](agent-workflows.md) are drawn by `node scripts/workflow-graphs.mjs`, into `docs/images/`. Each image's title and alt text on that page repeat the diagram's title and subtitle: change them together.

`tests/docs.test.ts` checks that the command line's commands and options are in the documents that list them, and that the instructions for agents read the same wherever they are repeated.

## The wide set

`samples/` and `corpus/` hold a few systems with exact expected results and reviewed verdicts. The wide set adds breadth: many more token libraries, checked without review. It asks only what holds without one: the check runs, it reads tokens, and no rule fires on more than half of a set's tokens, which most often means DTsanity misread the set.

```bash
npm run wide -- discover        # npm packages with JSON token files and a permissive license: wide/candidates.md
npm run wide -- fetch [name …]  # download the sources listed in wide/sources.json into wide/sets/
npm run wide -- run [name …]    # check every set: wide/report.md, flagged sets first
```

- **Local only.** Everything lives in `wide/`: the source list, the downloaded files and the reports. Add `wide/` to `.git/info/exclude` (or `.gitignore`) so none of it is committed.
- **Licenses.** `fetch` reads each source's license and fetches only permissive ones (MIT, Apache-2.0, BSD, ISC, MPL-2.0, CC0, Unlicense). `"localOnly": true` on an entry fetches another one for checking on this machine only; its `SOURCE.md` says so. Each set keeps its license and a `SOURCE.md` in a `.source/` folder, which the check skips.
- **Safe to fetch.** Downloads are unpacked and read only: nothing is installed and no package script runs.
- **Sources.** An entry is `{ "name", "npm", "path" }` or `{ "name", "github": "owner/repo", "ref", "path" }`; `path` keeps only the files under that folder. Many npm packages ship only built files (flat JSON, CSS); their token sources are often in the project's GitHub repository.
- **From flag to fix.** A flagged set is worth a look. When it shows a misreading that holds across systems, it's fixed the usual way: a test, the general rule, and the corpus to confirm nothing reviewed as right is lost.

## The cross-checks

Our own review judges our own findings, so four checks compare DTsanity with
sources we didn't write. They run only when asked, on this machine, against
the sample sets; `npm test` skips them, and none of their tools ships in the
app or the npm package. The reports of the first three stay on this machine:
git ignores them. How to read them is in
[corpus/README.md](../corpus/README.md#cross-checks-with-other-tools).

| Command | Compares DTsanity with | Report |
|---|---|---|
| `npm run crosscheck` | Terrazzo's DTCG parser and lint rules: format, type and value, token by token | `corpus/crosscheck.md` |
| `npm run crosscheck:color` | culori (gamut mapping, blending, WCAG), apca-w3 (APCA's reference code) and DaltonLens (color-blindness simulation, Machado and Brettel) on every pair and group, in every theme | `corpus/crosscheck-color.md` |
| `npm run crosscheck:references` | Style Dictionary, resolving each theme's files: broken and circular references, tokens defined twice | `corpus/crosscheck-references.md` |
| `npm run crosscheck:declared` | the contrast pairs the systems declare themselves (`corpus/declared/`): what DTsanity misses, and whether its measurement reaches their ratios | `corpus/crosscheck-declared.md` |
| `npm run crosscheck:all` | all four | |

`CROSSCHECK_SETS=<set>,<set>` limits a check to some sets.

- **DaltonLens** is Python. Set it up once; without it, the color check runs
  and leaves the color-blindness models out:

  ```bash
  python3 -m venv .crosscheck/venv && .crosscheck/venv/bin/pip install daltonlens==0.1.5
  ```

- **apca-w3** is under the W3 limited license, not MIT: fine as a development
  reference on this machine, never bundled.
- **A declared list** is added as `corpus/declared/<set>.json`, with a link to
  where it comes from and the sample's version of it, and a reader for it in
  `tests/crosscheck-declared.test.ts`.

## Before a release

Run `npm run crosscheck:all` (and `npm run corpus -- --check`) and read what
changed in the reports since the last release. A change to contrast, themes,
references or format checks shouldn't ship without having been compared once
against the outside tools. A new difference is reviewed like a misreading:
fixed by the usual rules, or written down in
[corpus/decisions.md](../corpus/decisions.md).
