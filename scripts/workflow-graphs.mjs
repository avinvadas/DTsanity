// Draws the diagrams of docs/agent-workflows.md: node scripts/workflow-graphs.mjs
// PNG at twice the size (1920 × 1440), drawn by Chrome: set CHROME if it isn't in its usual place on a Mac.
// 4:3, grayscale, light and dark, each with its use case as title and its flow as subtitle.
// Three entities, each always drawn the same way: DTsanity (solid, its logo), an agent (gray, robot)
// and a human (heavy outline, person). A tool the agent hands work to, such as Style Dictionary, is a
// dashed outline with its own logo in gray, and only ever exchanges with an agent. An entity appears
// once per diagram; the arrows say what is handed over, and what goes back and forth is drawn as a loop.
// A flow always starts with an agent or a human: DTsanity answers, it never initiates. Agents that work
// as one system are enclosed, and one of them is the human's point of contact, across the outline.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = new URL('..', import.meta.url);
const logoSource = readFileSync(new URL('src/ui/logo.ts', root), 'utf8');
const path = (name) => new RegExp(`const ${name} =\\s*'([^']+)'`).exec(logoSource)[1];
const [MARK, WORD] = [path('MARK'), path('WORD')];
// Style Dictionary's logo, from its repository (docs/src/assets/logo.png, Apache License 2.0).
const STYLE_DICTIONARY = readFileSync(new URL('scripts/assets/style-dictionary-logo.png', root)).toString('base64');

const THEMES = {
  light: { line: '#6b6b6b', agent: '#ececec', agentLine: '#c4c4c4', text: '#1a1a1a', soft: '#595959', solid: '#1a1a1a', onSolid: '#ffffff', page: '#ffffff' },
  dark: { line: '#9a9a9a', agent: '#2f2f2f', agentLine: '#5c5c5c', text: '#f2f2f2', soft: '#b3b3b3', solid: '#f2f2f2', onSolid: '#141414', page: '#141414' },
};

const WIDTH = 960, HEIGHT = 720, MARGIN = 64, W = 220, H = 84;
const GAP = 7; // between an arrow and the box it leaves or meets
const LEFT = MARGIN, MIDDLE = (WIDTH - W) / 2, RIGHT = WIDTH - MARGIN - W;

// 14 × 14 line icons.
const ICONS = {
  agent: '<rect x="1.5" y="4.5" width="11" height="8" rx="2"/><path d="M7 4.5V2M0 8v1.5M14 8v1.5M5.5 10.6h3"/><circle cx="7" cy="1.4" r=".7"/><path d="M4.9 7.6v.4M9.1 7.6v.4" stroke-width="1.6"/>',
  human: '<circle cx="7" cy="4" r="2.7"/><path d="M1.8 13c.3-3 2.4-4.6 5.2-4.6s4.9 1.6 5.2 4.6"/>',
};

function entity(t, [name, x, y]) {
  if (name === 'DTsanity')
    return `<rect x="${x}" y="${y}" width="${W}" height="${H}" rx="10" fill="${t.solid}"/><svg x="${x + 35}" y="${y + (H - 40) / 2}" width="150" height="40" viewBox="16.31 7.85 531.56 143.16" fill="${t.onSolid}"><path d="${MARK}" fill-rule="evenodd"/><path d="${WORD}"/></svg>`;
  const human = name === 'Human', tool = name === 'Style Dictionary';
  const paint = human ? `fill="${t.page}" stroke="${t.text}" stroke-width="3"` : tool ? `fill="${t.page}" stroke="${t.line}" stroke-width="1.5" stroke-dasharray="7 5"` : `fill="${t.agent}" stroke="${t.agentLine}"`;
  // A tool's logo in gray, darker on the light page so it holds its own beside the text.
  const icon = tool ? `<img src="data:image/png;base64,${STYLE_DICTIONARY}" width="30" height="30" style="filter:grayscale(1) ${t === THEMES.light ? 'brightness(.62) contrast(1.6)' : 'contrast(1.15)'}">` : `<svg width="28" height="28" viewBox="-.7 0 15.4 14" fill="none" stroke="${t.text}" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round">${ICONS[human ? 'human' : 'agent']}</svg>`;
  return `<rect x="${x}" y="${y}" width="${W}" height="${H}" rx="10" ${paint}/><foreignObject x="${x}" y="${y}" width="${W}" height="${H}"><div xmlns="http://www.w3.org/1999/xhtml" style="height:100%;display:flex;align-items:center;justify-content:center;gap:9px;font-size:22px;font-weight:600;white-space:nowrap;color:${t.text}">${icon}${name}</div></foreignObject>`;
}

/** Agents that work as one system, enclosed, with the name on the outline. */
const enclosure = (t, [name, x, y, w, h]) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="18" fill="none" stroke="${t.line}" stroke-width="1.5" stroke-dasharray="2 6" stroke-linecap="round"/><foreignObject x="${x + 24}" y="${y - 14}" width="${w - 48}" height="28"><span xmlns="http://www.w3.org/1999/xhtml" style="display:inline-block;padding:0 10px;font-size:17px;line-height:28px;background:${t.page};color:${t.soft}">${name}</span></foreignObject>`;

/** An arrow along right-angled points, with rounded corners. */
function arrow(t, points) {
  const r = 16;
  const toward = ([x, y], [x2, y2]) => [x + Math.sign(x2 - x) * r, y + Math.sign(y2 - y) * r];
  const d = points.map((p, i) => {
    if (i === 0) return `M${p}`;
    if (i === points.length - 1) return `L${p}`;
    return `L${toward(p, points[i - 1])}Q${p} ${toward(p, points[i + 1])}`;
  });
  return `<path d="${d.join('')}" fill="none" stroke="${t.line}" stroke-width="2" marker-end="url(#a)"/>`;
}

/** What is handed over: one line or more, the first one's baseline at y. */
const label = (t, [text, x, y, anchor = 'middle']) =>
  text
    .split('\n')
    .map((line, i) => `<text x="${x}" y="${y + i * 22}" font-size="18" text-anchor="${anchor}" fill="${t.text}">${line}</text>`)
    .join('');

// notes: how long a loop repeats, set inside it: text, x and, unless it's the row's, y. boxes: [name, x, y]. arrows: the points it runs along, then its label: what is handed over, x, y, anchor.
const ROW = 396, OVER = 306, UNDER = 570; // the row where two loops meet at the agent, and the levels its loops run at
const ONE = 236, TWO = 572; // the two rows of the cycles that go around the frame
const GRAPHS = {
  'own-change': {
    title: 'Check an agent’s own change',
    subtitle: ['An agent has its tokens checked before and after a change, and again after every fix.', 'Where the rules don’t say what to do, it asks a human and goes on from the decision.'],
    boxes: [['Human', LEFT, ROW], ['Agent', MIDDLE, ROW], ['DTsanity', RIGHT, ROW]],
    arrows: [
      [[[524, ROW - GAP], [524, OVER], [786, OVER], [786, ROW - GAP]], ['Design tokens set', 655, OVER - 14]],
      [[[786, ROW + H + GAP], [786, UNDER], [524, UNDER], [524, ROW + H + GAP]], ['Findings', 655, UNDER + 28]],
      [[[436, ROW + H + GAP], [436, UNDER], [174, UNDER], [174, ROW + H + GAP]], ['Open questions', 305, UNDER + 28]],
      [[[174, ROW - GAP], [174, OVER], [436, OVER], [436, ROW - GAP]], ['Decision', 305, OVER - 14]],
    ],
  },
  'pull-request': {
    title: 'Gate a pull request',
    subtitle: ['An agent opens a pull request, and DTsanity checks the tokens before and after it.', 'A human approves it from the findings, or returns what needs fixing to the agent.'],
    boxes: [['Agent', LEFT, ONE], ['DTsanity', RIGHT, ONE], ['Human', RIGHT, TWO]],
    arrows: [
      [[[LEFT + W + GAP, ONE + H / 2], [RIGHT - GAP, ONE + H / 2]], ['Pull request', 480, ONE + H / 2 - 14]],
      [[[786, ONE + H + GAP], [786, TWO - GAP]], ['Findings,\nbefore and after', 772, 441, 'end']],
      [[[RIGHT - GAP, TWO + H / 2], [174, TWO + H / 2], [174, ONE + H + GAP]], ['What needs fixing', 480, TWO + H / 2 - 14]],
    ],
  },
  review: {
    title: 'Give a reviewer evidence',
    subtitle: ['A reviewer agent weighs DTsanity’s findings and the author agent’s explanation, round by round.', 'The author agent then brings the reviewed change to a human, and takes back the response.'],
    enclosure: ['Author-Reviewer agent system', LEFT, 196, WIDTH - 2 * MARGIN, 312],
    boxes: [['DTsanity', MIDDLE, 224], ['Author agent', LEFT + 24, 344], ['Reviewer agent', RIGHT - 24, 344], ['Human', LEFT + 24, 578]],
    arrows: [
      [[[198, 344 - GAP], [198, 266], [MIDDLE - GAP, 266]], ['Design tokens set', 276, 252]],
      [[[LEFT + 24 + W + GAP, 386], [RIGHT - 24 - GAP, 386]], ['Explanation', 480, 372]],
      [[[MIDDLE + W + GAP, 266], [762, 266], [762, 344 - GAP]], ['Findings', 684, 252]],
      [[[762, 428 + GAP], [762, 474], [276, 474], [276, 428 + GAP]], ['What needs fixing', 519, 460]],
      [[[184, 428 + GAP], [184, 578 - GAP]], ['Reviewed\nchange', 170, 536, 'end']],
      [[[212, 578 - GAP], [212, 428 + GAP]], ['Response', 226, 547, 'start']],
    ],
  },
  cleanup: {
    title: 'Clean up an existing system',
    subtitle: ['An agent refines one part in rounds, as a change can leave findings or cause new ones.', 'Once a human approves the part, the agent goes on to the next.'],
    notes: [['Repeat according\nto part needs', 655], ['Once approved,\non to the next part', 305]],
    boxes: [['Human', LEFT, ROW], ['Agent', MIDDLE, ROW], ['DTsanity', RIGHT, ROW]],
    arrows: [
      [[[524, ROW - GAP], [524, OVER], [786, OVER], [786, ROW - GAP]], ['Design tokens set', 655, OVER - 14]],
      [[[786, ROW + H + GAP], [786, UNDER], [524, UNDER], [524, ROW + H + GAP]], ['Findings', 655, UNDER + 28]],
      [[[436, ROW + H + GAP], [436, UNDER], [174, UNDER], [174, ROW + H + GAP]], ['Refined part', 305, UNDER + 28]],
      [[[174, ROW - GAP], [174, OVER], [436, OVER], [436, ROW - GAP]], ['Approval, or what to refine', 305, OVER - 14]],
    ],
  },
  build: {
    title: 'Check before the build',
    subtitle: ['An agent has its tokens checked, and fixes them in rounds until they pass.', 'It then sends the tokens that pass to Style Dictionary, and the build comes back to it.'],
    notes: [['Until the tokens pass', 480, 340]],
    boxes: [['DTsanity', MIDDLE, 200], ['Agent', MIDDLE, 384], ['Style Dictionary', MIDDLE, 568]],
    arrows: [
      [[[MIDDLE - GAP, 414], [280, 414], [280, 242], [MIDDLE - GAP, 242]], ['Design tokens set', 266, 327, 'end']],
      [[[MIDDLE + W + GAP, 242], [680, 242], [680, 414], [MIDDLE + W + GAP, 414]], ['Findings', 694, 327, 'start']],
      [[[MIDDLE + W + GAP, 438], [680, 438], [680, 610], [MIDDLE + W + GAP, 610]], ['Tokens that pass', 694, 537, 'start']],
      [[[MIDDLE - GAP, 610], [280, 610], [280, 438], [MIDDLE - GAP, 438]], ['Built code,\nor build errors', 266, 526, 'end']],
    ],
  },
};

function draw(g, t) {
  const heading = `<text x="${MARGIN}" y="92" font-size="34" font-weight="700" fill="${t.text}">${g.title}</text>${g.subtitle.map((line, i) => `<text x="${MARGIN}" y="${128 + i * 27}" font-size="19" fill="${t.soft}">${line}</text>`).join('')}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}" font-family="'Sofia Sans', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"><defs><marker id="a" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M2 1L8 5L2 9" fill="none" stroke="${t.line}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></marker></defs><rect width="${WIDTH}" height="${HEIGHT}" fill="${t.page}"/>${heading}${g.enclosure ? enclosure(t, g.enclosure) : ''}${g.arrows.map(([points, text]) => arrow(t, points) + label(t, text)).join('')}${(g.notes ?? []).map(([text, x, y = OVER + 35]) => text.split('\n').map((line, i) => `<text x="${x}" y="${y + i * 23}" font-size="17" text-anchor="middle" fill="${t.soft}">${line}</text>`).join('')).join('')}${g.boxes.map((box) => entity(t, box)).join('')}</svg>`;
}

const chrome = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const out = new URL('docs/images/', root);
mkdirSync(out, { recursive: true });
const work = mkdtempSync(join(tmpdir(), 'workflow-graphs-'));
try {
  for (const [name, g] of Object.entries(GRAPHS))
    for (const [theme, t] of Object.entries(THEMES)) {
      const page = join(work, `${name}-${theme}.html`);
      writeFileSync(page, `<!doctype html><meta charset="utf-8"><style>body{margin:0}svg{display:block}</style>${draw(g, t)}`);
      const png = fileURLToPath(new URL(`agent-${name}-${theme}.png`, out));
      execFileSync(chrome, ['--headless', `--user-data-dir=${join(work, 'profile')}`, '--hide-scrollbars', '--force-device-scale-factor=2', `--window-size=${WIDTH},${HEIGHT}`, `--screenshot=${png}`, `file://${page}`], { stdio: 'ignore' });
    }
} finally {
  rmSync(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
console.log(`${Object.keys(GRAPHS).length} diagrams, light and dark, in docs/images/`);
