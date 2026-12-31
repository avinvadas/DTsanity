/// <reference types="vitest/config" />
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { defineConfig, type Plugin } from 'vite';
import { FONT_HOST } from './src/fonts/resolve';
import { viteSingleFile } from 'vite-plugin-singlefile';

/**
 * Content Security Policy injected into the built page.
 *
 * Everything is inlined by vite-plugin-singlefile, so the page needs no
 * external scripts, styles, fonts or images. `connect-src` stays open to
 * https (and local http) only so the user can load token files from a link to a repository.
 * The hosted build also loads Umami's visit counter (see ANALYTICS); the
 * strict build never does.
 */
/**
 * Which build a page is: the commit (with "+changes" when the working tree
 * had uncommitted edits) and the build time. Shown in the page source and the
 * console, so a hosted copy can be told apart from a newer local one.
 */
function buildStamp(): string {
  const git = (cmd: string) => {
    try {
      return execSync(cmd, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
    } catch {
      return '';
    }
  };
  const commit = git('git rev-parse --short HEAD') || 'unknown';
  const dirty = git('git status --porcelain --untracked-files=no -- src index.html') ? '+changes' : '';
  return `${commit}${dirty} ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

/**
 * Visit counting on the hosted site only (Umami: cookieless, no recording).
 * It ignores the part of the address after "#", which can name a place taken
 * from the user's files, and counts only on dtsanity.com, so local copies send
 * nothing. Its requests go to the same https origin, which connect-src allows.
 */
const ANALYTICS = {
  origin: 'https://cloud.umami.is',
  tag: '<script defer src="https://cloud.umami.is/script.js" data-website-id="5cb8cc0c-f90f-41f4-8c5b-636b0b995bd2" data-exclude-hash="true" data-domains="dtsanity.com,www.dtsanity.com"></script>',
};

function csp(strict: boolean, stamp: string): Plugin {
  const policy = [
    "default-src 'none'",
    strict ? "script-src 'unsafe-inline'" : `script-src 'unsafe-inline' ${ANALYTICS.origin}`,
    "style-src 'unsafe-inline'",
    // The hosted page can show samples in an online typeface, once the person asks (src/ui/typefaces.ts).
    strict ? 'font-src data:' : `font-src data: ${FONT_HOST}`,
    'img-src data: blob:',
    'connect-src https: http://localhost:* http://127.0.0.1:*',
    // The page `dtsanity compare` opens keeps time in a worker made from its own text (src/ui/line.ts).
    ...(strict ? ['worker-src blob:'] : []),
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
  return {
    name: 'tt-csp',
    apply: 'build',
    transformIndexHtml(html) {
      const meta = `<meta http-equiv="Content-Security-Policy" content="${policy}">`;
      const label = `<meta name="tt-build" content="${strict ? 'strict' : 'hosted'}">`;
      const version = `<meta name="tt-version" content="${stamp}">`;
      const analytics = strict ? '' : `\n    ${ANALYTICS.tag}`;
      return html.replace('<!-- tt:csp -->', `${meta}\n    ${label}\n    ${version}${analytics}`);
    },
  };
}

/** The licenses travel with the built page, as a comment at its end: DTsanity's own, then those of what it includes. */
function licenses(): Plugin {
  return {
    name: 'tt-licenses',
    apply: 'build',
    transformIndexHtml(html) {
      const text = ['LICENSE', 'THIRD-PARTY-NOTICES.txt'].map((f) => readFileSync(new URL(f, import.meta.url), 'utf8').trim()).join('\n\n');
      return html.replace('</body>', () => `</body>\n<!--\n${text.replaceAll('-->', '-- >')}\n-->`);
    },
  };
}

export default defineConfig(({ mode, command }) => {
  const strict = mode === 'strict';
  // The dev server serves the working tree as it changes: a commit stamped at start would go stale.
  const stamp = command === 'serve' ? 'dev (working tree)' : buildStamp();
  return {
    base: './',
    define: { __STRICT__: JSON.stringify(strict), __VERSION__: JSON.stringify(stamp) },
    plugins: [csp(strict, stamp), licenses(), viteSingleFile()],
    build: {
      outDir: strict ? 'dist-strict' : 'dist',
      target: 'es2022',
    },
    test: {
      include: ['tests/**/*.test.ts'],
      environment: 'node',
    },
  };
});
