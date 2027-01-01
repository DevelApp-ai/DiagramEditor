import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

function readDocument(path: string): string {
  return readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
}

const acceptance = readDocument('docs/ACCEPTANCE_CRITERIA.md');
const release = readDocument('docs/RELEASE.md');
const operations = readDocument('docs/OPERATIONS.md');
const contributing = readDocument('docs/CONTRIBUTING.md');
const architecture = readDocument('docs/ARCHITECTURE.md');
const readme = readDocument('README.md');
const changelog = readDocument('CHANGELOG.md');
const readiness = readDocument('PRODUCTION_READINESS.md');

describe('release documentation contracts', () => {
  it('maps every release blocker without pre-checking candidate items', () => {
    expect(acceptance).not.toMatch(/- \[[ xX]\]/);
    for (const issue of [112, 113, 115, 116, 117, 118]) {
      expect(acceptance).toContain(`/issues/${issue}`);
    }
    expect(acceptance).toContain(
      'Baseline evidence does not pre-check a future release candidate'
    );
    expect(acceptance).toContain('Candidate pending');
    expect(acceptance).toContain('No criterion is currently marked N/A');
    expect(acceptance).toContain('df561eecd5872490178207b7b0ddc048e4fea051');
    expect(acceptance).toContain('Baseline main CI #402 and CodeQL #87 succeeded');
    expect(acceptance).toContain('Real tagged-asset evidence');
  });

  it('records the merged artifact baseline without claiming release completion', () => {
    expect(readiness).toContain('df561eecd5872490178207b7b0ddc048e4fea051');
    expect(readiness).toContain(
      '[PR #132](https://github.com/DevelApp-ai/DiagramEditor/pull/132)'
    );
    expect(readiness).toContain('bfba01fff661ebc74ed029fafc79ce47885a6cbb');
    expect(readiness).toContain('CI #401');
    expect(readiness).toContain('CodeQL #86');
    expect(readiness).toContain('CI #402');
    expect(readiness).toContain('CodeQL #87');
    expect(readiness).toContain('Real tagged-asset evidence');
    expect(changelog).toContain('baseline main CI #402 and');
    expect(changelog).toContain('CodeQL #87');
  });

  it('documents exact notes and gated idempotent publication', () => {
    expect(release).toContain('`vX.Y.Z`');
    expect(release).toContain('SERVER_VERSION');
    expect(release).toContain('never falls back to `Unreleased`');
    expect(release).toContain('before extracting notes or publishing');
    expect(release).toContain('wrong-commit release is refused');
  });

  it('distinguishes stdio operations from unimplemented hosted capabilities', () => {
    expect(operations).toContain(
      'There is no hosted service, hosted staging environment, or hosted production environment'
    );
    expect(operations).toContain('`NODE_ENV` is not read by the current server');
    expect(operations).toContain(
      'No production incident drill, named operational owner'
    );
    expect(operations).toContain('/issues/115');
    expect(operations).toContain(
      'Lars selected local-only stdio for the first release on 2026-12-27'
    );
    expect(operations).toContain('does not mark hosted-only criteria N/A');
    expect(operations).not.toContain(
      'A local-only release scope has not yet been approved'
    );
    expect(acceptance).toContain(
      'scope selection does not itself mark hosted-only'
    );
  });

  it('keeps merge and compatibility guidance aligned with evidence', () => {
    expect(contributing).toContain('Wait for green `all_ok`');
    expect(contributing).toContain('/issues/116');
    expect(contributing).toContain('/issues/118');
    expect(readme).not.toContain('Connect with any MCP client');
    expect(readme).toContain('not completed independent-client certification');
    expect(architecture).toContain('Current Verification Limits');
  });

  it('documents both archives, clean smoke, retention, and gated npm publication', () => {
    expect(release).toContain('diagrameditor-X.Y.Z.tgz');
    expect(release).toContain('diagrameditor-X.Y.Z-source.tar.gz');
    expect(release).toContain('SHA256SUMS');
    expect(release).toContain('clean-installation smoke');
    expect(release).toContain('previous known-good');
    expect(release).toContain('the tag workflow does not run `npm publish`');
    expect(release).toContain('byte-compares every new or existing asset');
    expect(operations).toContain('previous known-good artifact rollback drill');
    expect(readme).toContain('npm run hooks:install');
    expect(contributing).toContain('node scripts/smoke-packed-release.mjs release-assets');
  });

  it('uses the corrected draw.io MCP implementation reference', () => {
    expect(changelog).toContain(
      '[PR #67](https://github.com/DevelApp-ai/DiagramEditor/pull/67)'
    );
    expect(changelog).not.toContain('end-to-end tests (#66)');
  });
});
