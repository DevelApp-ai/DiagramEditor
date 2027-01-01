# Changelog

All notable changes to this project are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the
project adheres to [Semantic Versioning](https://semver.org/).

## [Unreleased]

## 1.0.0 - 2026-12-27

### Added
- Agent skill at `skills/diagrameditor/SKILL.md` with safe MCP workflows,
  stable-ID and session-replacement guidance, draw.io fidelity limits, and a
  contract test that keeps its tool documentation synchronized.
- MCP tools `export_drawio` and `import_drawio`, exposing the draw.io
  (mxGraphModel XML) persistence boundary over the MCP protocol. Same input
  limits and structured error handling as the JSON tools; covered by protocol,
  tool-contract, security, and end-to-end tests
  ([PR #67](https://github.com/DevelApp-ai/DiagramEditor/pull/67)).
- draw.io (mxGraphModel XML) import/export: `importDiagramFromDrawioXml` /
  `exportDiagramToDrawioXml` in `src/persistence/drawio.ts`, with a strict,
  hand-rolled parser (no XML dependencies) and integration tests including
  adversarial inputs (#21).
- Release automation: pushing an exact `vX.Y.Z` tag runs the full quality gate
  before notes extraction and idempotent GitHub Release creation (#24). The
  flow now builds deterministic source and npm-style archives, writes
  `SHA256SUMS`, smoke-tests clean source and npm installations, and uploads
  byte-verified assets directly to the GitHub Release without Actions artifact
  storage (#113). No tag, GitHub Release, or npm package has been created yet.
- Pre-commit hook (installed explicitly with `npm run hooks:install`):
  secret-pattern scan and eslint on staged files (#25). Dependency installation
  no longer writes to `.git` automatically (#113).

### Changed
- Documentation updated to reflect the draw.io format subset, evidence-linked
  acceptance criteria, the actual stdio operations scope, and the release and
  pre-commit processes.
- Readiness evidence now records merged PR #132, baseline main CI #402 and
  CodeQL #87, and Lars's local-only stdio scope selection without treating
  hosted-only N/A approval or operational sign-off as complete (#116).
- CI and release pipelines now use local-primary `z13-a-linux` lanes with
  hosted fallback and cancellation, budget-gated hosted skipping based on the
  raw probe result, a pair-aware `all_ok` reconciler, and idempotent gated
  publication (#114).

### Fixed
- Secret scanning now resolves pull-request and push ranges before invoking
  TruffleHog. Main pushes no longer compare `main` with itself, missing or
  identical bases fall back to full history, and annotated tags are peeled to
  their commits (#114).
- Reconcile open PRs when CI or CodeQL workflow runs complete. Live PR #119
  verification produced no `check_run` reconciler for Actions-owned checks, so
  `workflow_run` now provides the finalizer while `check_run` covers third-party
  checks (#114).
- Branch-push CI is limited to `main`, removing duplicate branch-push plus PR
  suites. Release notes require the exact version section, annotated tags are
  peeled to their commit before gate evaluation, and publication verifies the
  tag commit to prevent stale notes and conflicting releases (#114).
- CI audit job restored to green: bumped `vitest` and
  `@vitest/coverage-v8` to `^5.0.5` and regenerated the lockfile, resolving
  six npm audit advisories in the dev-dependency tree, including the high
  severity `source-map-js` (GHSA-68fv-2mgg-jv7q) and `vite` advisories and
  the `@vitest/mocker` manual-mock injection advisory (GHSA-qxg6-89mg-rqv8).

## 0.1.0 - 2026-09-25

### Added
- MCP server over stdio: `initialize`, `tools/list`, `tools/call`, `ping` with
  six editor tools (`create_diagram`, `add_node`, `add_edge`,
  `validate_diagram`, `export_json`, `import_json`).
- Test suites: MCP protocol conformance, tool contracts, untrusted-input
  security, and client-over-stdio end-to-end tests.
- LICENSE (ISC), CHANGELOG, `.nvmrc`, `engines` field, CODEOWNERS.
- Coverage thresholds enforced in CI; `npm audit` in a dedicated job.

### Fixed
- TypeScript pinned to `~6.0.3` (typescript-eslint compatibility), fixing the
  `validate` CI job that had failed on every PR since the TypeScript 7 bump.
- TruffleHog action pinned to a released commit instead of `@main`.
