# Production Readiness Assessment

Current status: **Not production ready**

Assessment date: 2026-12-23  
Evidence update: 2026-12-30  
Parent tracker: [#112 - Release readiness: close all DiagramEditor production release gaps](https://github.com/DevelApp-ai/DiagramEditor/issues/112)  
Pipeline implementation: [#114 - CI and release pipelines: add local/hosted race pairs and enforce one full gate](https://github.com/DevelApp-ai/DiagramEditor/issues/114)

## Verified baseline

- `main` at `1e94630ebfd8a2fc42bc4c1b1fb37d5473aec0e7` reports `protected: true`. The exact required-check, review, stale-review, and up-to-date-branch settings are not exposed by the connector and still need admin verification in #116.
- The stdio MCP server exposes eight tools: diagram creation, node/edge editing, validation, JSON import/export, and draw.io XML import/export.
- Unit, integration, protocol-conformance, tool-contract, untrusted-input security, and stdio e2e suites exist. The e2e suite uses the repository-written `McpClientProcess`, not an independent MCP SDK or target agent.
- PR #111 passed `validate`, `audit`, `secret-scan`, `Analyze (javascript-typescript)`, and the placeholder `all_ok` check. Branch-push plus PR triggers also produced duplicate quality suites on that PR.
- The repository and `package.json` declare MIT, with copyright DevelApp.ai ApS.
- `package.json`, `package-lock.json`, and `SERVER_VERSION` in `src/mcp/server.ts` now declare `1.0.0`; `CHANGELOG.md` has a dated `1.0.0 - 2026-12-27` section; there are no tags or GitHub Releases.

## Release gap register

| Gap | Current evidence | Tracker | Release effect |
| --- | --- | --- | --- |
| CI, aggregate gate, and release gate | PR #119, PR #120, PR #121, PR #123, PR #128, and PR #129 merged the local/hosted gates, workflow-completion finalizer, event-specific scan ranges, budget-gated hosted fallback, and accepted evidence. Base main `1e94630` has successful CI #398 and CodeQL #83 in Actions history. Live local-green/hosted-budget-skip evidence, automated gate and idempotency negative controls, and external runner prerequisites are recorded below. Lars accepted this evidence on 2026-12-27 | [#114](https://github.com/DevelApp-ai/DiagramEditor/issues/114) | Verified |
| Version, changelog, tag, and notes | Manifest, lockfile, and `SERVER_VERSION` now declare `1.0.0`, and the changelog has a dated `1.0.0 - 2026-12-27` section. The draw.io MCP entry cites PR #67. The exact `v1.0.0` tag, GitHub Release, and candidate-specific notes evidence still require the other blockers and Lars's approval | [#117](https://github.com/DevelApp-ai/DiagramEditor/issues/117) | Blocking |
| Installable artifact and rollback retention | Deterministic source and npm-style archives, `SHA256SUMS`, direct byte-verified GitHub Release asset upload, and clean source/npm MCP smoke are implemented in the validate and release lanes. No real tagged asset, npm publication, retained previous artifact, or rollback drill exists yet | [#113](https://github.com/DevelApp-ai/DiagramEditor/issues/113) | Blocking |
| Independent MCP and draw.io compatibility | No independent MCP SDK/Inspector or target-agent smoke, and no draw.io desktop render/edit/export round-trip evidence. README and contributing now label the Inspector command as a manual example only | [#118](https://github.com/DevelApp-ai/DiagramEditor/issues/118) | Blocking |
| Acceptance evidence and branch-protection verification | `docs/ACCEPTANCE_CRITERIA.md` now links baseline evidence and names every blocker without pre-checking candidate items. README, release, operations, architecture, and contributing guidance is reconciled with the implemented flow. Exact ruleset settings and Lars's sign-off remain unverified | [#116](https://github.com/DevelApp-ai/DiagramEditor/issues/116) | Blocking |
| Production operations and ownership | The operations baseline now states the actual stdio-only runtime and removes unimplemented hosted capabilities from current practice. No exercised staging, rollback, incident drill, hosted observability, retained previous artifact, named owner, or approved local-only scope exists | [#115](https://github.com/DevelApp-ai/DiagramEditor/issues/115) | Blocking for hosted deployment; N/A for local-only stdio only with Lars's explicit approval |

## Pipeline implementation in #114

PR #119 squash-merged as `8b91f491652dd8d2d24175cb12b40228b53b4c5b`, and PR #120 squash-merged as `84aa1e0865eac1c0edad57b5fe06d52fc51f34c7`. Their final PR heads had nine green checks and green `all_ok`; `workflow_run` reconcilers #11 and #12 then completed successfully. [Diagnostic evidence](https://github.com/DevelApp-ai/DiagramEditor/issues/114#issuecomment-7981825667) isolated the main CI #374 and #376 secret-scan failures to `base: main` and `head: HEAD` resolving to the same commit.

PR #121 squash-merged as `40e430963b886e7c6e58f1e00bf19a0264284dd6`. On head `8090f17f04111c7780e2123b214963fd94976740`, hosted validate, audit, and secret-scan passed, CodeQL #65 succeeded, and `all_ok` was green while local Z13 quality jobs stayed queued. [Main CI #378](https://github.com/DevelApp-ai/DiagramEditor/actions/runs/51265333857) then proved the push-event fix: `Resolve the secret-scan range` and `TruffleHog` both succeeded on hosted, alongside hosted validate/audit and [CodeQL #66](https://github.com/DevelApp-ai/DiagramEditor/actions/runs/51265333033). [All-ok #15](https://github.com/DevelApp-ai/DiagramEditor/actions/runs/51265506986) later completed successfully with both reconcilers green, proving `workflow_run` finalization but not hosted stand-down. The [step-level diagnostic](https://github.com/DevelApp-ai/DiagramEditor/issues/114#issuecomment-7982230781) records the earlier job state. The completed-green-main-CI, budget-gated hosted-skip, and documented negative-control evidence is recorded below:

- `validate`, `audit`, and `secret-scan` run as explicit `z13-a-linux` and `ubuntu-latest` pairs. The hosted lane follows its local sibling before checkout/install and self-cancels after local success. Local failure, timeout, or an unreachable runner makes hosted carry the suite. A `hosted-fallback-armed` gate on `z13-a` skips hosted legs when the latest hosted probe is not successful, preventing hosted-budget failures from poisoning PR checks.
- Branch-push CI is restricted to `main`, removing the duplicate branch-push plus PR suites. Semver tags use the release workflow instead.
- Secret scanning resolves exact PR base/head or push before/after commits before invoking TruffleHog. Missing or identical bases fall back to full history rather than an empty scan, annotated tag objects are peeled to commits, and invalid heads fail closed.
- The `all_ok` placeholder is replaced by a local-primary/hosted-fallback reconciler with per-head concurrency. A pair is green when either lane succeeds, failed only when both lanes reach terminal non-success, and pending otherwise. Missing checks and CodeQL stay pending, and reconciler lanes do not gate themselves. The `hosted-fallback-armed` gate is excluded from the verdict. Completed `CI` and `CodeQL - Code Quality` workflow runs finalize open PRs; `check_run` remains for third-party checks and a daily schedule is the backstop.
- Release publishers peel the checked-out tag to its commit, then wait for the three quality pairs and that commit's CodeQL check. Publication is idempotent, so overlapping lanes can verify an existing release but cannot create conflicting releases.
- Release notes come only from the exact `vX.Y.Z` changelog section. `Unreleased` and older sections are never fallback notes.
- Unit and contract tests cover pair verdicts, queued and cancelled lanes, missing checks, duplicate check runs, exact notes extraction, idempotent publication, event-specific scan ranges, and workflow structure.

[PR #123](https://github.com/DevelApp-ai/DiagramEditor/pull/123) merged as [c1ac923](https://github.com/DevelApp-ai/DiagramEditor/commit/c1ac9233b05e7b1c88b9d0d28f9c3705eee7fed2) with a merge commit rather than the conventional squash; that history-shaped deviation is retained and recorded. It adds the two-hour hosted availability probe, the `hosted-fallback-armed` gate on `z13-a`, hosted-lane skip behavior when the latest probe is not successful, per-head reconciler concurrency, and exclusion of the gate lane from `scripts/ci-gate.mjs`. On head `0edc479fa487d9c8f9dc4ac1410dcffc28338ff9`, [CI #382](https://github.com/DevelApp-ai/DiagramEditor/actions/runs/51944024054) and [all-ok #29](https://github.com/DevelApp-ai/DiagramEditor/actions/runs/51944024010) succeeded: local validate, audit, secret-scan, and the local reconciler passed, hosted counterparts skipped, and [CodeQL #70](https://github.com/DevelApp-ai/DiagramEditor/actions/runs/51944021143) passed. [Main CI #383](https://github.com/DevelApp-ai/DiagramEditor/actions/workflows/ci.yml), CodeQL #71, and all-ok #33 later succeeded on then-current main `c1ac923`. The [hosted probe history](https://github.com/DevelApp-ai/DiagramEditor/actions/workflows/hosted-probe.yml) contains workflow-level successful runs #1-#3. Workflow-level success is not treated as hosted availability; the gate reads the raw job conclusion. [PR #128](https://github.com/DevelApp-ai/DiagramEditor/pull/128) and [CI #388](https://github.com/DevelApp-ai/DiagramEditor/actions/runs/52078961001) subsequently showed local quality lanes passing with hosted lanes budget-skipped while those probe runs existed. This proves the budget-gated skip path, not hosted stand-down after a local success.

[PR #128](https://github.com/DevelApp-ai/DiagramEditor/pull/128) squash-merged as [61ba21f](https://github.com/DevelApp-ai/DiagramEditor/commit/61ba21f21584c47792e926157ea9c14573789039). Post-merge [Actions history](https://github.com/DevelApp-ai/DiagramEditor/actions) shows main CI #390 and CodeQL #74 successful. Lars accepted the remaining evidence on 2026-12-27 as a documented negative control rather than a real tag. In `.github/workflows/release.yml`, both publishers run `Verify the full release gate` before notes extraction and publication, and `tests/unit/workflow-race.test.ts` preserves that ordering. `tests/unit/ci-gate.test.ts` covers missing checks or CodeQL staying pending, dual-lane and CodeQL failures, and hosted failure absorbed by local success. `tests/unit/publish-release.test.ts` covers existing same-commit releases without a create POST, concurrent create conflicts, and wrong-commit refusal. The [PR #128 local validate job](https://github.com/DevelApp-ai/DiagramEditor/actions/runs/52079212106/job/161031699633) completed `Test with coverage` successfully. No tags or GitHub Releases exist. External prerequisites are runner-group access for `z13-a-linux` quality/release jobs and the `z13-a` budget gate; hosted availability uses the raw probe job conclusion rather than workflow-level status.

[PR #129](https://github.com/DevelApp-ai/DiagramEditor/pull/129) squash-merged as [608f9d3](https://github.com/DevelApp-ai/DiagramEditor/commit/608f9d318c623d8c67b371eb5c7a4a5be52b70c1). Post-merge [Actions history](https://github.com/DevelApp-ai/DiagramEditor/actions) shows CI #394, CodeQL #78, and all-ok #58/#59 successful. #114 is closed as completed with planning status Done; parent #112 and the other release-gap children remain open.

[PR #131](https://github.com/DevelApp-ai/DiagramEditor/pull/131) squash-merged as [1e94630](https://github.com/DevelApp-ai/DiagramEditor/commit/1e94630ebfd8a2fc42bc4c1b1fb37d5473aec0e7), aligning the `1.0.0` manifest, lockfile, server version, and dated changelog metadata. Post-merge [Actions history](https://github.com/DevelApp-ai/DiagramEditor/actions) shows CI #398, CodeQL #83, and all-ok #72 successful. The exact tag, GitHub Release title, and candidate-specific notes evidence remain pending in #117.

## Artifact implementation in #113

The artifact flow adds a runtime-only clean build, an executable compiled server bin, and a deterministic pure-Node packer for both a source archive and an npm-style tarball. Entries are sorted by code point and have normalized ownership, timestamps, and modes. Direct ustar and stored-block gzip writing avoids runner tar, ICU, and zlib version differences. The packer compares two independent builds of each archive and writes `SHA256SUMS` for both. The npm archive contains compiled runtime files, README, LICENSE, changelog, readiness and runtime documentation, and the agent skill, but no compiled tests or repository hooks. The source archive contains the source, tests, lockfile, build configuration, scripts, workflows, and docs, but no `.git`, dependencies, build output, coverage, or generated assets.

Both validate lanes and both release publishers run the packer and a clean-consumer smoke. The smoke verifies checksums, installs the npm tarball into an empty directory, starts the installed bin, and checks `initialize` plus the exact eight-tool `tools/list`. It separately extracts the source archive, runs `npm ci` and `npm run build`, and repeats the MCP smoke. Direct GitHub Release asset upload downloads and byte-compares new and existing assets, accepts matching retries, refuses different-byte overwrites, and re-verifies concurrent create or upload conflicts. These controls use no Actions artifact quota.

Real tagged-asset evidence, actual npm publication, a retained previous known-good artifact, and a clean-consumer rollback drill remain pending. The tag workflow does not run `npm publish`; registry publication requires parent #112 clearance, a green candidate, and Lars's later explicit approval. The first release has no previous released artifact, so #113 and the artifact rollback acceptance criterion remain open until that evidence exists.

## What exists today

- Diagram domain model and validation in `src/domain/diagram.ts`.
- JSON persistence in `src/persistence/json.ts` and draw.io mxGraphModel XML persistence in `src/persistence/drawio.ts`.
- MCP server over stdio with JSON-RPC 2.0 and eight editor tools in `src/mcp/` and `src/server/main.ts`.
- Agent guidance in `skills/diagrameditor/SKILL.md`, with a contract test that keeps its tool documentation synchronized.
- Coverage-gated tests, dependency audit, pinned TruffleHog scanning, and pre-commit checks.
- MIT LICENSE, changelog, architecture/contributing/release/operations baselines, and this gap register.

## Release decision

Do not create the first tag or GitHub Release until #117, #113, and #118 are closed, #116 has evidence-backed acceptance criteria and verified branch protection, and #115 is either completed for the chosen hosted scope or explicitly marked N/A for a local-only stdio release by Lars.

## Tracking rules

- Keep this file updated in each related pull request and link the evidence, not just the intention.
- Close only sub-issues whose implementation and verification are complete, with a comment naming the merged PR.
- Keep parent #112 open until every applicable child is complete and Lars gives the final production sign-off.
