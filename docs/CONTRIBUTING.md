# Developer Setup

## Requirements

- Node.js 22.12+ (see `.nvmrc`)
- npm 10+

## Install

```bash
npm ci
npm run hooks:install
```

The hook command is optional and explicit. Installing dependencies no longer writes to `.git` automatically.

## Local Validation

```bash
npm run lint
npm run typecheck
npm run build
npm test
npm run test:coverage
```

After `npm run build`, run `node scripts/pack-release.mjs release-assets` and `node scripts/smoke-packed-release.mjs release-assets` to exercise deterministic source/npm archives and clean-installation MCP smoke. Packing uses only Node.js built-ins. The smoke installs packages with npm, so run it in the normal development environment or CI rather than an offline restricted sandbox.

Note: the e2e suite (`tests/e2e`) spawns the built server from `dist/`. It builds automatically if `dist/` is missing, but CI always builds first.

## Branches and Merging

- All changes land on `main` through pull requests; keep PRs small and focused.
- Wait for green `all_ok` on the exact PR head. It requires a successful lane in each `validate`, `audit`, and `secret-scan` pair, plus CodeQL. A hosted lane may be budget-skipped when its local sibling carries the pair. Do not merge while `all_ok` is pending or failed.
- Use squash merges. The squash commit title follows `Title (#PR-number)`. Record any merge-method deviation explicitly in the PR and its tracker.
- If both lanes of a pair fail, fix the cause before merging. For an audit failure, bump the affected dependency and regenerate `package-lock.json`, or pin a reviewed safe override.
- [CODEOWNERS](../.github/CODEOWNERS) names `@larsbuch` for every path. The exact required-check, review, stale-review, and up-to-date-branch settings still need admin verification in [#116](https://github.com/DevelApp-ai/DiagramEditor/issues/116); do not infer them from CODEOWNERS.

## Testing the MCP Server Manually

```bash
npm run build
npx @modelcontextprotocol/inspector node dist/src/server/main.js
```

The server speaks newline-delimited JSON-RPC 2.0 on stdio, so you can also drive it with plain pipes. The Inspector command is a manual example, not attached acceptance evidence. Independent SDK or Inspector, target-agent, and draw.io desktop verification remains in [#118](https://github.com/DevelApp-ai/DiagramEditor/issues/118).

## Test Suites

- `tests/unit` - domain logic and release/workflow contracts.
- `src/persistence/*.integration.test.ts` - JSON and draw.io XML persistence boundaries.
- `tests/mcp` - protocol conformance, tool contracts, untrusted-input robustness.
- `tests/e2e` - repository-written client process over stdio; this is not independent SDK or target-agent evidence.
