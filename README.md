# DTsanity

**Design tokens validator and accessibility checker.** Load your design token files, see what breaks the DTCG spec or fails contrast and color blindness, fix it in place, and download the fixed set. It runs entirely in your browser: your tokens never leave it.

## What it checks

- **DTCG format**: structure, types, values, references and metadata (spec 2025.10), with one-click fixes you can undo.
- **Contrast**: every text and UI pair against WCAG 2.2 AA, AAA or APCA, in every theme.
- **Color blindness**: pairs and status colors (danger, success…) simulated for protanopia, deuteranopia, tritanopia and achromatopsia.
- **Tiers**: base, semantic and component tokens, and whether each points at the right tier.
- **Color scales**: lightness order, near-duplicates, hue drift, gamut (sRGB, P3), with a curve editor to reshape them.
- **Themes**: light, dark and brand variants, each checked on its own.
- **Legacy formats**: Tokens Studio and Style Dictionary v3, converted to DTCG and back.

## Close the loop

- **Get fixed files**: the whole token set as you loaded it, with your changes, in one zip with a `CHANGES.md`.
- **Copy as prompt**: every remaining finding as one prompt to paste into your AI assistant, which can work through each one by your design system's rules. It also suits your own tooling or a ticket.

## Privacy

Everything happens on the page: nothing is uploaded or stored. The only request it makes is for a URL you enter. To check, watch the Network tab in your browser's developer tools while you load a file, or run the strict build offline.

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

The offline check prints the same report as the page's findings report, for a folder of token files. It only reads the files and sends nothing. It exits with 1 while findings remain, so a script, CI or an assistant can check its own changes:

```bash
node dist-cli/dtsanity-check.mjs path/to/tokens --summary
```

The same check is the npm package `dtsanity` (`npx dtsanity path/to/tokens`; `--help` lists its options). `npm run build:npm` builds it in `npm-package/`, and [npm-package/PUBLISHING.md](npm-package/PUBLISHING.md) says how to release it. `public/llms.txt` tells AI agents what DTsanity checks and how to run it; it is built next to the page.

## How it gets better

DTsanity is tested against the token files of open-source design systems. Every finding on them gets a reviewed verdict (right, misreading, or a convention a system may reject), and each check earns a grade from how often it is right. The aim is not to find every issue, but to report the right ones with very high probability, from a few general rules that hold across systems.

- [The maturity record](corpus/README.md): how verdicts and grades work, and when a rule may be added
- [The current grades](corpus/report.md), and [the decisions](corpus/decisions.md) behind each change
- `npm run corpus` re-checks every sample system and refreshes the grades

## Make it yours

[How DTsanity reads a token system](docs/how-dtsanity-reads.md) walks through every decision it makes, from reading the files to the findings report: the evidence each step uses, where it lives in the code, and what you can tune. Teams can keep their settings in a `dtsanity.config.json` beside their tokens ([example](dtsanity.config.example.json)); forks can change the word lists and thresholds each step uses.

## More

- [How DTsanity reads a token system](docs/how-dtsanity-reads.md)
- [Features in detail](docs/features.md)
- [Development: project layout](docs/development.md)
- [Plan](PLAN.md)
- [Sample token sets](samples/README.md) from fifteen open-source design systems, for testing

## License

DTsanity is open source under the [MIT License](LICENSE). What it includes from others is listed in [third-party notices](THIRD-PARTY-NOTICES.txt).

The design token sets in `samples/` and `samples-thin/` belong to their owners and stay under their own licenses, in each set's folder.

DTsanity is provided as is, without warranty of any kind. Its checks help find issues; they don't certify accessibility or compliance, and they aren't legal advice. You're responsible for how you use it and its results, and for reviewing any fixes it makes. As far as the law allows, its author isn't liable for any loss or damage that comes from using it.

Created by [Avin Vadas](https://avinvadas.com).
