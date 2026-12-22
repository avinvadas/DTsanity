// npm run build:cli [-- <out file>]
// npm run build:npm   the same check as the npm package, in npm-package/ (see npm-package/PUBLISHING.md)
//
// Bundles DTsanity's offline check (src/cli/check.ts) into one file that runs with Node 18+ and
// no dependencies: node dist-cli/dtsanity-check.mjs <folder> [--summary]. It reads token files
// and prints the report a fresh DTsanity tab gives; nothing is sent anywhere.
import { execSync } from 'node:child_process';
import { copyFileSync, readFileSync } from 'node:fs';
import { build } from 'esbuild';

const git = (cmd) => {
  try {
    return execSync(cmd, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return '';
  }
};
const commit = git('git rev-parse --short HEAD') || 'unknown';
const dirty = git('git status --porcelain --untracked-files=no -- src') ? '+changes' : '';
const npm = process.argv[2] === '--npm';
const out = npm ? 'npm-package/dtsanity.mjs' : (process.argv[2] ?? 'dist-cli/dtsanity-check.mjs');
// The package says its own name and version, and the commit it was built from.
const pkg = npm ? JSON.parse(readFileSync('npm-package/package.json', 'utf8')) : undefined;
const version = npm ? `${pkg.version} (${commit}${dirty}, offline check)` : `${commit}${dirty} (offline check)`;

await build({
  entryPoints: ['src/cli/check.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node18',
  outfile: out,
  define: { __VERSION__: JSON.stringify(version), __PACKAGE__: JSON.stringify(pkg?.name ?? '') },
  banner: { js: '#!/usr/bin/env node\n// DTsanity offline check. Reads token files and prints a report; sends nothing anywhere.' },
  logLevel: 'warning',
});
// The page `dtsanity compare` opens: the strict build, which counts nothing and sends nothing.
if (npm) copyFileSync('dist-strict/index.html', 'npm-package/compare.html');
if (npm) for (const f of ['LICENSE', 'THIRD-PARTY-NOTICES.txt']) copyFileSync(f, `npm-package/${f}`);
console.log(`Built ${out}`);
