# DTsanity development

## Project layout

Plain TypeScript with native custom elements, no framework. Vite is used only to build.

```
src/json/      lossless JSON parser/serializer (keeps key order and formatting byte-for-byte)
src/model/     token model: collection, $type inheritance, $extends, alias and $ref resolution, Tokens Studio sets
src/validate/  DTCG 2025.10 rules (structure, types, values, references, metadata) with suggested fixes
src/legacy/    Tokens Studio / Style Dictionary v3 ↔ DTCG conversion
src/color/     Color.js bridge: DTCG colors, OKLCH analysis, display formats, gamut mapping
src/palette/   base-tier palettes, step order and lightness placement, scale checks
src/semantic/  foreground/background pairs, re-aliasing, status-color siblings
src/contrast/  WCAG 2.2 / APCA levels, pass ranges, step distance, cross-palette parity
src/curves/    curve model: monotone splines, anchor, presets, gamut fitting, contrast-targeted lightness, batch mapping
src/themes/    theme detection (file names, Tokens Studio $themes, $extensions modes) and the all-themes view
src/state/     store, settings, undoable edits and fixes
src/io/        loading (file, drop, URL), export, the fixed-set zip with CHANGES.md, the findings report
src/ui/        custom elements
tests/         Vitest suites and fixture token files
```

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

