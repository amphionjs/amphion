# Releasing

Amphion uses [Changesets](https://github.com/changesets/changesets) for versions and changelogs, and npm **staged publishing** with trusted publishing (OIDC). No npm token is stored anywhere, and CI can never make a release public on its own: a maintainer approves every version with 2FA.

## For every change to a published package

```bash
pnpm changeset
```

Pick the packages that changed and the bump type, then write one line for the changelog. Commit the generated file in `.changeset/` with your change. Packages marked `"private": true` (every package that has not been released yet) are skipped.

## How a release goes out

1. The `Release` workflow runs on every push to `master`.
2. If there are pending changesets, it opens (or updates) a pull request named **chore: version packages** that bumps versions and writes the changelogs.
3. When that pull request is merged, the workflow builds every package and runs `scripts/stage-release.ts`. It **stages** each package version that is not on npm yet (dependencies first), with a provenance statement, and pushes a git tag such as `create-amphion@0.0.2`. The job summary lists what was staged.
4. A maintainer approves each staged version with 2FA, dependencies first:
   - on npmjs.com: open the package and approve the staged version, or
   - in a terminal: `npm stage list <package>`, then `npm stage approve <stage-id>`.

   Only then does the version become public. To refuse a staged version, use `npm stage reject <stage-id>` (and delete its git tag).
5. Once every new version is public, a maintainer deprecates all the earlier versions: `node scripts/deprecate-previous.ts`. Until 1.0, only the latest release is supported, so npm warns anyone who installs an older one. The script makes one request per package, and skips packages with nothing left to deprecate, so it can be run again after a failure. `--dry-run` lists what it would deprecate. It finds the released packages in `packages/` itself, so new packages need no change; a released package removed from the repo is not covered, so deprecate all its versions by hand (`npm deprecate <name> "<message>"`).

### 2FA

npm asks for 2FA in the browser on every approval and deprecation, with a security key or a passkey (the only kinds npm lets you set up since October 2025). A passkey saved on your phone makes each one quick: when you add it on npmjs.com, pick "Use a phone or tablet" in the browser's prompt and scan the QR code.

Never use a granular access token that bypasses 2FA instead: it would undo what staged publishing protects, and npm is taking those powers away from such tokens.

Why staged: with direct publishing, anyone who compromises the workflow (a malicious dependency in CI, a merged bad pull request, a hijacked account) could ship a malicious version to every user. With staged publishing, a release always needs a human with 2FA.

To see what would be staged without uploading anything: `node scripts/stage-release.ts --dry-run` (after a version bump).

## One-time setup per package

On npmjs.com, open the package's **Settings**, then **Trusted Publisher**:

1. Choose **GitHub Actions**. Organization or user: `amphionjs`. Repository: `amphion`. Workflow filename: `release.yml`. Environment: leave empty.
2. Leave **Allow npm publish** and **Allow npm dist-tag** unchecked, so the workflow can only stage.
3. After the first staged release is approved, set **Publishing access** to require 2FA and disallow tokens.

A brand-new `@amphion/*` package is not on npm yet, so it cannot have a trusted publisher. Publish its first version manually from a maintainer's machine, from a clean checkout of the version commit, after `pnpm build`:

```bash
cd packages/<name>
pnpm publish --access public
```

Use `pnpm publish`, not `npm publish`. pnpm replaces the `workspace:^` ranges with real versions and applies `publishConfig.exports`, which leaves out the `amphion-source` condition. `npm publish` would upload a package that cannot be installed. Publish dependencies first (`core`, then `encryption`, `cli`, `http` and `validator`), then configure each package as above.

## READMEs on npm

npm shows each package's `README.md` from its published tarball, and only a new release can change it. Every version bump therefore updates the README of each bumped package:
- the status line names the new version and what changed: `> **Status: alpha (v0.2).** ...`;
- the examples match the release.

`tests/repo/packages.test.ts` fails while a released package's status line names an older version. On a version pull request opened by the Release workflow, push the README changes to its branch before merging it.

## One version for the framework

Every `@amphion/*` package shares one version: `.changeset/config.json` puts them in a Changesets fixed group (`"fixed": [["@amphion/*"]]`). A changeset for any of them bumps all of them, so `@amphion/core@0.1.x` always goes with `@amphion/http@0.1.x`. Private packages are skipped until they are released. `create-amphion` is outside the group and has its own version. When the framework version moves past the ranges in `packages/create-amphion/template/package.json`, a test fails until you update them.

## A release that adds a package

A release that adds a package mixes the two paths: new packages are published by hand, the others are staged by CI. v0.2 (database and orm) went out like this:

1. **Make the version commit locally.** Remove `private`, write the changesets, run `pnpm changeset version`, update the template ranges and every bumped package's `README.md` (see below), and run the full suite. Commit it as `chore: version packages`.
   - If a feature commit already carried a changeset, the Release workflow has opened its own **chore: version packages** pull request. Close it without merging: it cannot include packages that are still private, or the template's ranges.
2. **Check the existing packages' trusted publishers** just before the release (see above): a configuration that no CI publish validates expires after about two days.
3. **Publish the new packages by hand** from that commit, after `pnpm build`, with `pnpm publish --access public`. Confirm 2FA promptly: if the confirmation is late, npm stages the version instead; approve it, never publish again.
4. **Wait until npm serves the new packages.** `npm view @amphion/<name>@<version> version` must print the version, for every new package, not only the last one published (v0.3 hit this on the second of five). Right after a manual publish, npmjs.com shows the version as "validating" for a few minutes, and `npm view` does not see it yet.
   - Pushed too early, the Release workflow tries to stage the new package itself. It has no trusted publisher yet, so npm answers `401 Unauthorized`, and the run stops (v0.2 hit this).
   - Re-run the failed job once `npm view` sees the version.
5. **Push.** No changesets are pending, so the Release workflow stages every version that is not on npm yet. It skips the new packages, which are already published. Approve the staged versions, dependencies first.
6. **Set up the new packages' trusted publishers** just before their first CI release.

A staged publish validates a trusted publisher, as a direct one does.
