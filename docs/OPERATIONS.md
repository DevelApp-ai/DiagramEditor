# Operations Runbook (Baseline)

## Current Runtime and Scope

- Build output is compiled TypeScript in `dist/`; the runtime is Node.js 22, with `package.json` requiring Node.js 22.12 or newer and `.nvmrc` selecting Node.js 22.
- The editor runs as an MCP server over stdio, launched by the client. There is no hosted service, hosted staging environment, or hosted production environment.
- Clients own the server process and persistence of exported diagrams.
- Lars selected local-only stdio for the first release on 2026-12-27, with hosted deployment later. This selection does not mark hosted-only criteria N/A or constitute operational sign-off. [#115](https://github.com/DevelApp-ai/DiagramEditor/issues/115) tracks the explicit N/A rationale, named operational owner, local rollback/incident evidence, and final approval.

## Environment Configuration

- No runtime secrets or hosted environment variables are required by the current [stdio entrypoint](../src/server/main.ts).
- `NODE_ENV` is not read by the current server. Do not use it as a substitute for the explicit N/A rationale or operational sign-off tracked in [#115](https://github.com/DevelApp-ai/DiagramEditor/issues/115).

## Process Lifecycle

- The [server entrypoint](../src/server/main.ts) reads newline-delimited JSON-RPC from stdin and writes responses to stdout.
- SIGINT and SIGTERM exit with code 0. Malformed input receives a JSON-RPC parse error; handler failures receive an internal-error response rather than intentionally terminating the process.
- Each connection holds one stateful editor session. Clients must not assume that separate connections share diagram state.

## Observability and Health

- No metrics, structured-log pipeline, alerting, hosted health endpoint, or on-call rotation exists.
- CI is the current health baseline: lint, typecheck, build, coverage-gated tests, deterministic source/npm packing, clean-installation MCP smoke, dependency audit, secret scanning, CodeQL, and the pair-aware `all_ok` gate. See the [CI workflow](../.github/workflows/ci.yml), [release workflow](../.github/workflows/release.yml), and [#114](https://github.com/DevelApp-ai/DiagramEditor/issues/114).
- Quality and release lanes depend on the external Z13 runner group and service availability. Hosted fallback is armed from the raw hosted-probe job conclusion, not the probe workflow's displayed overall status.

## Backup and Recovery

- Clients export diagrams as JSON with `export_json` and own persistence of those files. The server has no durable backend, snapshots, or point-in-time recovery.
- The [release runbook](RELEASE.md) defines deterministic source and npm archives, `SHA256SUMS` verification, direct GitHub Release asset retention, and a clean-directory rollback procedure. The publisher retains existing assets and refuses different-byte overwrites.
- Real attached-asset evidence and a previous known-good artifact rollback drill remain blocking in [#113](https://github.com/DevelApp-ai/DiagramEditor/issues/113). The first release has no previous released artifact, so no rollback drill has been exercised yet.
- Durable backend snapshots and restore drills are future requirements only if such storage is introduced; they are not current capabilities.

## Incident Response and Ownership

- The [security baseline](SECURITY_BASELINE.md) requires immediate rotation of detected credentials and a tracked verification process.
- No production incident drill, named operational owner, approved hosted SLO, severity response target, or alerting policy is currently evidenced. These remain blocking in [#115](https://github.com/DevelApp-ai/DiagramEditor/issues/115) rather than being presented as operating practice.
- Release gate and publication behavior is documented in [Release Strategy](RELEASE.md). Acceptance evidence and unresolved sign-off items are tracked in [Production Readiness Sign-off Criteria](ACCEPTANCE_CRITERIA.md).
