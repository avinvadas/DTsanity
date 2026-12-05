# Publishing the npm package

The package is DTsanity's offline check (`src/cli/check.ts`) as one file, `dtsanity.mjs`, with no dependencies. This folder holds what npm publishes; `package.json` and `README.md` are kept in git, the rest is built.

## Each release

1. Set the version in `npm-package/package.json` (0.1.0, then 0.1.1 for fixes, 0.2.0 for new checks or changed output).
2. Build and test:

   ```bash
   npm test
   npm run build:npm
   ```

3. See what will be published, without publishing:

   ```bash
   npm pack --dry-run ./npm-package
   ```

   It should list five files: `dtsanity.mjs`, `package.json`, `README.md`, `LICENSE`, `THIRD-PARTY-NOTICES.txt`, about 100 kB packed.

4. Publish (signed in with `npm login`; npm asks for your one-time code):

   ```bash
   npm publish ./npm-package
   ```

5. Commit the version change.

## The first time

Create an account at npmjs.com and turn on two-factor authentication. The name `dtsanity` was free on 2026-12-05; it is yours once the first version is published.
