# DTsanity

Checks design token files on your own machine: the [DTCG format](https://www.designtokens.org/), tier references, color contrast (WCAG 2.2 or APCA) and color-blind accessibility. It prints a findings report that you, a script or an AI assistant can fix from.

Nothing is sent anywhere. It only reads your files, unless you run `fix`, which writes only the files its safe fixes change.

The same checks run in the browser at [dtsanity.com](https://dtsanity.com), with fixes you can apply and download.

## Use

```bash
npx @avinvadas/dtsanity path/to/tokens
```

Or install it, for the whole computer or one project, and the command is just `dtsanity`:

```bash
npm install -g @avinvadas/dtsanity
npm install --save-dev @avinvadas/dtsanity
```

The commands below are written as installed; without installing, type `npx @avinvadas/dtsanity` in place of `dtsanity`. The summary's suggestions follow the way you ran it.

Requires Node.js 18 or later. Every `.json`, `.json5` and `.jsonc` file in the folder and its subfolders is read; `node_modules` and folders starting with `.` are skipped. DTCG files are read as they are, and Tokens Studio and Style Dictionary files too.

It starts with a summary: the findings by part, how many have a safe fix, and the commands for what you may want next. Nothing more happens unless you ask:

| Command | What it does |
|---|---|
| `dtsanity [folder]` | The summary. |
| `dtsanity report [folder]` | The findings report, every part: what is wrong, where, and when it's done. |
| `dtsanity report <part> [folder]` | One part's report. |
| `dtsanity fix [folder]` | Apply the safe fixes, those that never change what a token means. Writes only the files they change. |
| `dtsanity fix <part> [folder]` | Apply one part's safe fixes. |

The parts: `format` (DTCG format), `tiers` (tier references), `contrast` (color contrast), `vision` (color-blind accessibility), `scales` (color scales) and `typography`.

| Option | What it does |
|---|---|
| `--dry-run` | With `fix`: say what would change, and write nothing. |
| `--json` | With `report`: each finding as data (its rule, its line of the report, how many places, whether it counts). |
| `--summary` | With `report`: only the counts, by rule. |
| `--rules a,b` | With `report`: only these rules' findings. |
| `--config file` | Settings: contrast target and level (`"contrast": "wcag"` or `"apca"`, and `"contrastLevel"`: `"AA"`, `"AAA"`, `"Lc 60"` or `"Lc 75"`), legacy formats, each rule's level. By default, `dtsanity.config.json` in the folder, if there is one. Save one from What to check on dtsanity.com (“Save as config file”). |
| `--version`, `--help` | The version, and how to use it. |

Exit code: 0 when nothing counted is found, 1 when findings remain, 2 when it can't run or finds no token files. A script, CI or an assistant can run it again after each change until it passes.

`fix` writes a Tokens Studio or Style Dictionary file it changes in the DTCG format, whole, as the page's fixed files are. The summary names those files before you run anything, and `fix --dry-run` lists every file it would write.

## With an assistant

The report is written for an assistant to act on: each finding says what is wrong, where, and when it's done. One way to work through it:

1. Run `npx @avinvadas/dtsanity tokens/` for the summary.
2. Optionally, run `dtsanity fix` for the safe fixes, all at once or one part at a time.
3. Give the assistant `dtsanity report <part>`, one part at a time, or the whole report.
4. Run the check again after its changes, until it passes or only design decisions remain.

The report never prescribes a fix. Choices such as which color a token should use stay with the design system's owners.

## Configuration

```json
{
  "contrast": "wcag",
  "acceptLegacy": true,
  "policy": {
    "tier-reference": "info",
    "contrast-border": "error"
  }
}
```

`contrast` is `wcag` or `apca`. Each rule in `policy` can be `error`, `warning`, `info` or `off`. The rules and how files are read: [How DTsanity reads token files](https://github.com/avinvadas/DTsanity/blob/main/docs/how-dtsanity-reads.md).

## License

MIT. It includes [Color.js](https://colorjs.io) (MIT); see `THIRD-PARTY-NOTICES.txt`.
