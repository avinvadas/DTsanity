# DTsanity

**Design tokens validator and accessibility checker.** Load your design token files, see what breaks the DTCG spec or fails contrast and color blindness, fix it in place, and download the fixed set. It runs entirely in your browser: your tokens never leave it.

## What it checks

- **DTCG format**: structure, types, values, references and metadata (spec 2025.10), with one-click fixes you can undo.
- **Color contrast**: every text and UI pair against WCAG 2.2 AA or AAA, or APCA Lc 60 or Lc 75, in every theme, with the level each pair reaches.
- **Color-blind accessibility**: pairs and status colors (danger, success…) simulated for protanopia, deuteranopia, tritanopia and achromatopsia.
- **Tier references**: which tokens hold raw values, and whether each points at the right tier. Also a token named for one color whose value is clearly another.
- **Color scales**: lightness order, near-duplicates, hue drift, gamut (sRGB, P3), with a curve editor to reshape them.
- **Themes**: light, dark and brand variants, each checked on its own.
- **Legacy formats**: Tokens Studio and Style Dictionary v3, converted to DTCG and back.

## Close the loop

- **Compare with original**: drag a line across any view that shows colors or tokens to see them as you loaded them, beside how they are now.
- **Get fixed files**: the whole token set as you loaded it, with your changes, in one zip with a `CHANGES.md`.
- **Copy as prompt**: every remaining finding as one prompt to paste into your AI assistant, which can work through each one by your design system's rules. It also suits your own tooling or a ticket. With DTsanity installed in your project, it tells the assistant to check its own work with it.

## In your terminal, or with an AI agent

The same checks run on the command line, on your own machine, with nothing sent anywhere. Requires Node.js 18 or later. Install it in your project, or for the whole computer with `-g`:

```bash
npm install --save-dev @avinvadas/dtsanity
```

```bash
npx --no -- dtsanity path/to/tokens                   # a summary by part, and the commands for what's next
npx --no -- dtsanity report path/to/tokens            # the findings report, every part, as Markdown
npx --no -- dtsanity report contrast path/to/tokens   # one part: format, tiers, contrast, vision, scales, typography
npx --no -- dtsanity fix --dry-run path/to/tokens     # what the safe fixes would change, writing nothing
npx --no -- dtsanity fix path/to/tokens               # show them, ask, then apply them (or: fix <part>)
npx --no -- dtsanity undo path/to/tokens              # put the files back as they were before the last fix
npx --no -- dtsanity compare path/to/tokens           # open the browser on the tokens before and after
```

`--no` keeps npx from downloading anything: it runs the copy you installed. Installed for the computer, the command is just `dtsanity`.

- **It starts with a summary**: findings by part and rule, colored by severity at a terminal and plain when piped, then the commands you may want next. Nothing is written unless you run `fix`.
- **Safe fixes only**: `fix` applies the fixes that never change what a token means. It says what was found, what stays unfixed and what would be fixed, checks that no color comes out different (if one would, it stops), shows the before and after in your browser where a color can be read only after the fixes, and writes nothing until you say yes (`--yes` skips the question). It saves the original files on your computer first, and `undo` puts them back. A Tokens Studio or Style Dictionary file it changes is rewritten in the DTCG format, and the summary says so before you run it.
- **See the change**: `compare` opens your browser on the tokens as they were in the last git commit, beside how they are now, with a line to drag between them. `--with` names another commit or a folder instead. The page stays on your computer and sends nothing. While its tab stays open, the next comparison is shown there too.
- **Review an agent's changes**: with `--review`, the page waits for you. Keep each change, put the original back or adjust it, then hand the result back: the agent reads your changes back to you and carries on from your version. If its change causes new problems, it corrects them before the page opens.
- **For AI agents**: the report says, for each finding, what is wrong, where, and when it's done, and never which fix to make. An agent such as Claude Code runs the check before and after it changes token files, resolves or declines what its change caused, asks you about the design decisions, and works in a copy until you approve the change, with the before and after in your browser when a color changes ([how, step by step](npm-package/README.md#for-ai-agents)). The exit code is 0 when nothing counted is found, 1 while findings remain, 2 when it can't run or finds no token files, so it also fits a script or CI.
- **Settings**: `--config file`, or `dtsanity.config.json` in the folder: the contrast method, legacy formats, colors that must stay in the system (`fixedColors`), tokens used together whatever their names (`pairs`), each rule's level.

`dtsanity --help` lists every command and option. The [npm package's README](npm-package/README.md) has the details, and [llms.txt](public/llms.txt) tells AI agents how to use it.

This is how an agent checks its own change:

<a href="docs/agent-workflows.md">
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/agent-own-change-dark.png">
  <img width="640" src="docs/images/agent-own-change-light.png" title="Check an agent’s own change. An agent has its tokens checked before and after a change, and again after every fix. Where the rules don’t say what to do, it asks a human and goes on from the decision." alt="Check an agent’s own change. An agent has its tokens checked before and after a change, and again after every fix. Where the rules don’t say what to do, it asks a human and goes on from the decision. Diagram: The agent gives DTsanity the tokens before and after its change and gets the findings back. Open questions go to a human, whose decision returns to the agent.">
</picture>
</a>

[DTsanity in agentic workflows](docs/agent-workflows.md) shows four more: gating a pull request, giving a reviewer evidence, cleaning up an existing system, and checking tokens before a build.

## Privacy

Your files are read and checked on the page: their contents, what DTsanity finds in them and what you change are never uploaded, stored or sent anywhere. The page fetches files only from a repository link you enter: your browser asks the repository's host for them directly. If you choose to load a typeface your browser doesn't have, it asks fonts.bunny.net for that typeface by name; only names from that public library's own list are ever sent. The hosted site may count visits (pages opened, browser and device, country), never anything from your files, and records nothing on the page. To check, watch the Network tab in your browser's developer tools while you load a file. The strict build and the offline check count nothing and send nothing.

## Run it locally

Requires Node.js 20 or later.

```bash
npm install
npm run dev            # http://localhost:5173
npm test
npm run build          # hosted build: dist/index.html, one self-contained file
npm run build:strict   # strict build: the offline edition, runs from disk
npm run build:cli      # offline check: dist-cli/dtsanity-check.mjs, one file
npm run serve          # serve the strict build at http://127.0.0.1:4173, this machine only
```

The built page also opens straight from disk. Some browsers, Brave for one (seen on macOS), can't read a folder dragged from Finder onto a page opened that way (`file://`): files drop fine, and the same folders drop fine on a page with a web address. `npm run serve` serves the strict build at `http://127.0.0.1:4173`, to this machine only and with nothing sent anywhere. Add `-- dist` to serve the hosted build instead.

The offline check gives, for a folder of token files, a summary by part; `report` prints the same report as the page's findings report (all parts, or one), `fix` applies the page's safe fixes, only when asked, and `undo` takes them back. It sends nothing. It exits with 1 while findings remain, so a script, CI or an assistant can check its own changes:

```bash
node dist-cli/dtsanity-check.mjs path/to/tokens
```

The same check is the npm package [`@avinvadas/dtsanity`](https://www.npmjs.com/package/@avinvadas/dtsanity) (see [In your terminal, or with an AI agent](#in-your-terminal-or-with-an-ai-agent)). `npm run build:npm` builds it in `npm-package/`, and [npm-package/PUBLISHING.md](npm-package/PUBLISHING.md) says how to release it. `public/llms.txt` tells AI agents what DTsanity checks and how to run it; it is built next to the page.

## How it gets better

DTsanity is tested against the token files of open-source design systems. Every finding on them gets a reviewed verdict (right, misreading, or a convention a system may reject), and each check earns a grade from how often it is right. The aim is not to find every issue, but to report the right ones with very high probability, from a few general rules that hold across systems.

- [The maturity record](corpus/README.md): how verdicts and grades work, and when a rule may be added
- [The current grades](corpus/report.md), and [the decisions](corpus/decisions.md) behind each change
- `npm run corpus` re-checks every sample system and refreshes the grades
- `npm run wide` checks many more token libraries for breadth, on your own machine: it fetches permissively licensed ones into `wide/`, which git ignores, and flags sets where the check fails, reads nothing, or a rule fires on more than half the tokens. See [development](docs/development.md#the-wide-set)

## Make it yours

[How DTsanity reads a token system](docs/how-dtsanity-reads.md) walks through every decision it makes, from reading the files to the findings report: the evidence each step uses, where it lives in the code, and what you can tune. Teams can keep their settings in a `dtsanity.config.json` beside their tokens ([example](dtsanity.config.example.json)); forks can change the word lists and thresholds each step uses.

## More

- [How DTsanity reads a token system](docs/how-dtsanity-reads.md)
- [DTsanity in agentic workflows](docs/agent-workflows.md), with diagrams
- [Features in detail](docs/features.md)
- [Development: project layout](docs/development.md)
- [The original plan](PLAN.md), kept as a record
- [Sample token sets](samples/README.md) from fifteen open-source design systems, for testing

## License

DTsanity is open source under the [MIT License](LICENSE). What it includes from others is listed in [third-party notices](THIRD-PARTY-NOTICES.txt).

The design token sets in `samples/` and `samples-thin/` belong to their owners and stay under their own licenses, in each set's folder.

DTsanity is provided as is, without warranty of any kind. Its checks help find issues; they don't certify accessibility or compliance, and they aren't legal advice. You're responsible for how you use it and its results, and for reviewing any fixes it makes. As far as the law allows, its author isn't liable for any loss or damage that comes from using it.

Created by [Avin Vadas](https://avinvadas.com).
