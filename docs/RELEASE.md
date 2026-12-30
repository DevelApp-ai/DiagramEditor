# Release Strategy

## Current State

- No tag or GitHub Release exists. Lars selected `1.0.0` as the first stable version on 2026-12-27. The manifest, lockfile, `SERVER_VERSION`, and dated changelog section now use `1.0.0`; the exact `v1.0.0` tag and GitHub Release title remain uncreated and require Lars's later approval. [#117](https://github.com/DevelApp-ai/DiagramEditor/issues/117) tracks the remaining release-candidate evidence.
- The release workflow currently publishes notes only. It does not attach an installable artifact, checksums, or a retained previous artifact. [#113](https://github.com/DevelApp-ai/DiagramEditor/issues/113) tracks those requirements.
- Do not create the first tag until the release decision in [PRODUCTION_READINESS.md](../PRODUCTION_READINESS.md) permits it and Lars approves. Parent [#112](https://github.com/DevelApp-ai/DiagramEditor/issues/112) remains the final sign-off tracker.

## Version and Changelog

- Follow semantic versioning: `MAJOR.MINOR.PATCH`. Agree the next version with Lars rather than inferring it from the number of changes.
- Align `package.json`, `package-lock.json`, `SERVER_VERSION` in `src/mcp/server.ts`, the changelog heading, the tag, and the GitHub Release title.
- Use an exact tag of the form `vX.Y.Z`. The workflow's `v*.*.*` filter is only a trigger; the scripts enforce the exact form.
- Move the applicable `Unreleased` entries into a heading such as `## X.Y.Z - YYYY-MM-DD` or `## [X.Y.Z] - YYYY-MM-DD`. The heading contains the version without the leading `v`.
- The [notes extractor](../scripts/release-notes.mjs) reads only the exact version section. It refuses a missing or empty section and never falls back to `Unreleased` or an older version. Its [contract tests](../tests/unit/release-notes.test.ts) preserve that behavior, and the [release metadata tests](../tests/unit/release-metadata.test.ts) run the extractor against the real changelog and align the manifest, lockfile, and server version.

## Gate and Publication

1. Push the approved tag at the intended commit. The [release workflow](../.github/workflows/release.yml) starts the local-primary quality and release lanes, with hosted fallback controlled by the raw hosted-probe result.
2. Both publishers resolve the tag to its commit and run `node scripts/ci-gate.mjs` before extracting notes or publishing. The gate requires the three quality pairs and CodeQL. A budget-skipped hosted duplicate is covered only when its local sibling is green.
3. Extract notes from the exact changelog section with `node scripts/release-notes.mjs CHANGELOG.md "$GITHUB_REF_NAME" notes.md`.
4. Run `node scripts/publish-release.mjs notes.md`. Publication is idempotent: an existing release is accepted only for the same commit, a concurrent create is re-verified, and a wrong-commit release is refused. The [publication tests](../tests/unit/publish-release.test.ts) and [workflow ordering tests](../tests/unit/workflow-race.test.ts) preserve these controls.

[#114](https://github.com/DevelApp-ai/DiagramEditor/issues/114) records Lars's acceptance of the automated negative controls instead of a real tag dry-run. That acceptance does not authorize creating a tag while the other release blockers remain open.

## Rollout and Rollback

- The current runtime is a local stdio server. No hosted staging or production environment exists. A future hosted rollout requires an exercised staging deployment, rollback, incident drill, observability, and named owner under [#115](https://github.com/DevelApp-ai/DiagramEditor/issues/115).
- Previous-artifact retention and clean-consumer rollback are not implemented. Do not describe the project as rollback-ready until [#113](https://github.com/DevelApp-ai/DiagramEditor/issues/113) supplies the artifact, checksums, retention, and clean-install evidence.
- Record the rollback decision and impact after every production incident once a supported distribution and operating scope exist.
