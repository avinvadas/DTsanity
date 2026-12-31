// Writes src/fonts/library.ts: the names and weights of the typefaces in the online library the page can show
// samples in. Only the names travel with the page, so a name that isn't public is never asked for.
// Run `node scripts/fonts.mjs [saved list.json]` now and then; the list grows slowly.
import { readFileSync, writeFileSync } from 'node:fs';

const from = process.argv[2];
const list = from ? JSON.parse(readFileSync(from, 'utf8')) : await (await fetch('https://fonts.bunny.net/list')).json();
const slug = (name) => name.toLowerCase().replace(/\s+/g, '-');
const lines = Object.entries(list)
  .filter(([key, f]) => f.variants?.latin && f.styles.includes('normal') && slug(f.familyName) === key && /^[\w .'&+-]+$/.test(f.familyName))
  .map(([, f]) => `${f.familyName}:${f.weights.filter((w) => w % 100 === 0).map((w) => w / 100).join('')}${{ serif: 's', monospace: 'm' }[f.category] ?? ''}`)
  .filter((l) => /:\d/.test(l))
  .sort();
writeFileSync(
  new URL('../src/fonts/library.ts', import.meta.url),
  `// Written by scripts/fonts.mjs. Don't edit by hand.\n/** Typefaces of the online library, as \`name:weights\`, each weight in hundreds, then \`s\` for a serif or \`m\` for a monospace. */\nexport const LIBRARY =\n  ${JSON.stringify(lines.join('|'))};\n`,
);
console.log(`${lines.length} of ${Object.keys(list).length} typefaces written.`);
