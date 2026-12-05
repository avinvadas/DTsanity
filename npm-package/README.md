# DTsanity

Checks design token files on your own machine: the [DTCG format](https://www.designtokens.org/), tier references, color contrast (WCAG 2.2 or APCA) and color-blind accessibility. It prints a findings report that you, a script or an AI assistant can fix from.

It only reads your files. Nothing is written, and nothing is sent anywhere.

The same checks run in the browser at [dtsanity.com](https://dtsanity.com), with fixes you can apply and download.

## Use

```bash
npx dtsanity path/to/tokens
```

Requires Node.js 18 or later. Every `.json`, `.json5` and `.jsonc` file in the folder and its subfolders is read; `node_modules` and folders starting with `.` are skipped. DTCG files are read as they are, and Tokens Studio and Style Dictionary files too.

| Option | What it does |
|---|---|
| `--summary` | Only the counts, by rule. |
| `--json` | Each finding as data: its rule, its line of the report, how many places, whether it counts. |
| `--rules a,b` | Only these rules' findings. |
| `--config file` | Settings: contrast target, legacy formats, each rule's level. By default, `dtsanity.config.json` in the folder, if there is one. |
| `--version`, `--help` | The version, and how to use it. |

Exit code: 0 when nothing counted is found, 1 when findings remain, 2 when it can't run. A script, CI or an assistant can run it again after each change until it passes.

## With an assistant

The report is written for an assistant to act on: each finding says what is wrong, where, and when it's done. A typical loop:

1. Run `npx dtsanity tokens/` and give the assistant the report with the files.
2. Let it make its changes.
3. Run the check again, and repeat until it passes or only design decisions remain.

The findings report never prescribes a fix. Choices such as which color a token should use stay with the design system's owners.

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
