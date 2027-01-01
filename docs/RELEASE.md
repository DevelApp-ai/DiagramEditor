# Release Strategy

## Current State

- No tag, GitHub Release, or npm package exists. Lars selected `1.0.0` as the first stable version on 2026-12-27. The manifest, lockfile, `SERVER_VERSION`, and dated changelog section use `1.0.0`; the exact `v1.0.0` tag and GitHub Release title remain uncreated and require Lars's later approval. [#117](https://github.com/DevelApp-ai/DiagramEditor/issues/117) tracks the remaining release-candidate evidence.
- [PR #132](https://github.com/DevelApp-ai/DiagramEditor/pull/132) merged deterministic source and npm-style archives, direct release-asset upload with checksums, and clean-installation smoke tests at `df561eecd5872490178207b7b0ddc048e4fea051`. The [PR validate job](https://github.com/DevelApp-ai/DiagramEditor/actions/runs/52724787719/job/163179253733) executed packing and clean source/npm MCP smoke, and post-merge [main Actions](https://github.com/DevelApp-ai/DiagramEditor/actions?query=branch%3Amain) records CI #402 and CodeQL #87 successful. Real tagged-asset evidence and a retained previous-artifact rollback drill remain blocking in [#113](https://github.com/DevelApp-ai/DiagramEditor/issues/113).
- Do not create the first tag until the release decision in [PRODUCTION_READINESS.md](../PRODUCTION_READINESS.md) permits it and Lars approves. Parent [#112](https://github.com/DevelApp-ai/DiagramEditor/issues/112) remains the final sign-off tracker.

## Version and Changelog

- Follow semantic versioning: `MAJOR.MINOR.PATCH`. Agree the next version with Lars rather than inferring it from the number of changes.
- Align `package.json`, `package-lock.json`, `SERVER_VERSION` in `src/mcp/server.ts`, the changelog heading, the tag, and the GitHub Release title.
- Use an exact tag of the form `vX.Y.Z`. The workflow's `v*.*.*` filter is only a trigger; the scripts enforce the exact form.
- Move the applicable `Unreleased` entries into a heading such as `## X.Y.Z - YYYY-MM-DD` or `## [X.Y.Z] - YYYY-MM-DD`. The heading contains the version without the leading `v`.
- The [notes extractor](../scripts/release-notes.mjs) reads only the exact version section. It refuses a missing or empty section and never falls back to `Unreleased` or an older version. Its [contract tests](../tests/unit/release-notes.test.ts) preserve that behavior, and the [release metadata tests](../tests/unit/release-metadata.test.ts) run the extractor against the real changelog and align the manifest, lockfile, and server version.

## Deterministic Artifacts

1. Run `npm run build`. The build cleans `dist/` and uses `tsconfig.build.json` to compile runtime source without compiling tests into the package.
2. Run `node scripts/pack-release.mjs release-assets`. The packer uses only Node.js built-ins and creates:
   - `diagrameditor-X.Y.Z.tgz`, with the compiled server and executable `diagrameditor` bin, library output, README, LICENSE, changelog, readiness document, runtime docs, and agent skill. Compiled tests, development dependencies, and repository hooks are excluded.
   - `diagrameditor-X.Y.Z-source.tar.gz`, with the source, tests, lockfile, build configuration, scripts, workflows, skills, and documentation. It excludes `.git`, `node_modules`, `dist`, coverage, and generated release output.
   - `SHA256SUMS`, covering both archives.
3. The packer sorts entries by code point, normalizes ownership, timestamps, and modes, marks only the compiled bin executable, and writes ustar plus stored-block gzip data directly. This avoids runner tar, locale, and zlib version differences. It packs twice in memory, and different bytes fail the build. Its [contract tests](../tests/unit/release-packaging.test.ts) inspect the resulting tar metadata, extraction round-trip, and file whitelist across different directories.
4. Run `node scripts/smoke-packed-release.mjs release-assets`. The smoke verifies both checksums, installs the npm tarball into an empty consumer directory, starts its installed bin, and checks `initialize` plus the exact eight-tool `tools/list`. It also extracts the source archive into another clean directory, runs `npm ci` and `npm run build`, and repeats the MCP smoke. Both validate lanes and both release publishers run these steps. No Actions artifact upload or artifact quota is involved.

## Gate and Publication

1. Push the approved tag at the intended commit. The [release workflow](../.github/workflows/release.yml) starts the local-primary quality and release lanes, with hosted fallback controlled by the raw hosted-probe result.
2. Both publishers resolve the tag to its commit and run `node scripts/ci-gate.mjs` before extracting notes or publishing. The gate also precedes installation, build, packing, and smoke steps. It requires the three quality pairs and CodeQL. A budget-skipped hosted duplicate is covered only when its local sibling is green.
3. Each publisher builds and packs the tagged commit, repeats the clean-installation smoke, then extracts notes with `node scripts/release-notes.mjs CHANGELOG.md "$GITHUB_REF_NAME" notes.md`.
4. Run `node scripts/publish-release.mjs notes.md release-assets`. Publication is idempotent: an existing release is accepted only for the same commit, a concurrent create is re-verified, and a wrong-commit release is refused. Assets upload directly to the GitHub Release, not through Actions artifacts. The publisher downloads and byte-compares every new or existing asset. Matching bytes are idempotent, different bytes are refused, and a concurrent upload conflict is re-verified. The [publication tests](../tests/unit/publish-release.test.ts) and [workflow ordering tests](../tests/unit/workflow-race.test.ts) preserve these controls.
5. npm registry publication is a separate, explicitly approved operation. The manifest has `publishConfig.access: public`, but the tag workflow does not run `npm publish`. After parent #112 clearance, a green candidate, and Lars's explicit npm approval, publish the exact attached tarball with `npm publish ./release-assets/diagrameditor-X.Y.Z.tgz --access public`. Do not substitute a freshly packed or different-byte artifact.

[#114](https://github.com/DevelApp-ai/DiagramEditor/issues/114) records Lars's acceptance of the automated gate negative controls instead of a real tag dry-run. That acceptance does not authorize creating a tag while the other release blockers remain open.

## Retention and Rollback

- Retain the current and previous known-good GitHub Releases with every archive and `SHA256SUMS`. The publisher never deletes or overwrites release assets. Older retention beyond the previous known-good artifact requires Lars's explicit decision.
- The first `1.0.0` release has no previous released artifact. Until a real previous artifact is retained and the following drill is exercised, do not describe the project as rollback-ready; [#113](https://github.com/DevelApp-ai/DiagramEditor/issues/113) remains open for that evidence.
- To roll back, stop the client-owned server process. Download all assets from the previous known-good GitHub Release into an empty directory and run `sha256sum -c SHA256SUMS`. Do not use an asset whose bytes differ from its published checksum.
- In a new clean consumer directory, run `npm init -y` and `npm install --save-exact /path/to/diagrameditor-X.Y.Z.tgz`, using the previous version's tarball. Start it with `node node_modules/diagrameditor/dist/src/server/main.js` and send newline-delimited `initialize` and `tools/list` requests. Confirm the previous `serverInfo.version` and all eight tools before reconnecting the client.
- Clients own exported diagram files and server processes. No server-state migration is needed for this stdio rollback. Record the rollback decision, version, checksum, smoke result, and customer impact after every production incident.
- A future hosted rollout additionally requires an exercised staging deployment, rollback, incident drill, observability, and named owner under [#115](https://github.com/DevelApp-ai/DiagramEditor/issues/115).
