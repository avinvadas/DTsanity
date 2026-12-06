# Publishing the npm package

The package is DTsanity's offline check (`src/cli/check.ts`) as one file, `dtsanity.mjs`, with no dependencies. This folder holds what npm publishes; `package.json` and `README.md` are kept in git, the rest is built.

## Each release

1. Set the version in `npm-package/package.json` (0.1.0, then 0.1.1 for fixes, 0.2.0 for new checks or changed output).
2. Build and test, and run the cross-checks ([Before a release](../docs/development.md#before-a-release)):

   ```bash
   npm test
   npm run crosscheck:all
   npm run build:npm
   ```

3. See what will be published, without publishing:

   ```bash
   npm pack --dry-run ./npm-package
   ```

   It should list five files: `dtsanity.mjs`, `package.json`, `README.md`, `LICENSE`, `THIRD-PARTY-NOTICES.txt`, about 100 kB packed.

4. Publish (signed in with `npm login`; npm asks you to confirm with your two-factor method). `publishConfig` in `package.json` makes the scoped package public:

   ```bash
   npm publish ./npm-package
   ```

5. Commit the version change.

## The first time

Create an account at npmjs.com and turn on two-factor authentication: npm refuses to publish without it.

The package is published under your own scope, `@avinvadas/dtsanity`. The plain name `dtsanity` was refused on 2026-12-05 as "too similar to existing package sanity": npm blocks new names close to a popular package, and it checks this only when you publish. Looking a name up (`npm view <name>`) shows only whether a package by that exact name exists, not whether npm will accept the name. Scoped names are never refused this way. Installed, the command is still `dtsanity`, from `bin` in `package.json`.
