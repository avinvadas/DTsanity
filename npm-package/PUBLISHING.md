# Publishing the npm package

The package is DTsanity's offline check (`src/cli/check.ts`) as one file, `dtsanity.mjs`, with no dependencies, and the page its `compare` command opens, `compare.html` (the strict build). This folder holds what npm publishes; `package.json` and `README.md` are kept in git, the rest is built.

## Each release

Releases are published by GitHub, from the workflow `.github/workflows/release.yml`, with no npm token and no approval link. npm trusts that workflow (see [Trusted publishing](#trusted-publishing)) and adds provenance: each version on npm links to the commit and the run that built it.

1. Set the version in `npm-package/package.json` (the last number for fixes, the middle one for new commands or checks, or changed output).
2. Run the cross-checks on this machine and read what changed ([Before a release](../docs/development.md#before-a-release)). They need the sample sets and tools that stay local, so the workflow doesn't run them:

   ```bash
   npm run crosscheck:all
   ```

3. Commit the version change and push it to `main`.
4. Tag that commit with the version, `v` first, and push the tag:

   ```bash
   git tag v0.4.0
   git push origin v0.4.0
   ```

The workflow then checks that the tag matches the version in `package.json`, runs the tests, builds the package, lists what it will publish and publishes it. Follow it on the repository's **Actions** tab. If a step fails, nothing is published; fix it, then delete the tag (`git push origin :refs/tags/v0.4.0` and `git tag -d v0.4.0`) and tag again.

### Publishing from this computer instead

If GitHub can't publish, the old way still works while token publishing is allowed (see below):

```bash
npm test
npm run build:npm
npm pack --dry-run ./npm-package   # six files: dtsanity.mjs, compare.html, package.json, README.md, LICENSE, THIRD-PARTY-NOTICES.txt
npm publish ./npm-package          # signed in with npm login; npm asks for your two-factor approval
```

The approval link expires after about 5 minutes. Don't push the version's tag afterwards, and don't re-run a failed release of it: the workflow would try to publish the same version again, and npm refuses that.

## Trusted publishing

Set once, on npmjs.com: the package's **Settings**, **Trusted publishing**, **GitHub Actions**:

| Field | Value |
|---|---|
| Organization or user | `avinvadas` |
| Repository | `DTsanity` |
| Workflow filename | `release.yml` |
| Environment name | (empty) |
| Allowed actions | `npm publish` turned on |

The fields are case-sensitive, and npm checks them only at the first publish. That first publish has to happen within 2 days of saving, or the setting expires and must be added again. `repository.url` in `package.json` must stay `git+https://github.com/avinvadas/DTsanity.git`.

Once a release has been published this way, npm suggests turning off token publishing: under **Settings**, **Publishing access**, choose **Require two-factor authentication and disallow tokens**. Trusted publishing keeps working; publishing from this computer then stops.

## The first time

Create an account at npmjs.com and turn on two-factor authentication: npm refuses to publish without it.

The package is published under your own scope, `@avinvadas/dtsanity`. The plain name `dtsanity` was refused on 2026-12-05 as "too similar to existing package sanity": npm blocks new names close to a popular package, and it checks this only when you publish. Looking a name up (`npm view <name>`) shows only whether a package by that exact name exists, not whether npm will accept the name. Scoped names are never refused this way. Installed, the command is still `dtsanity`, from `bin` in `package.json`.
