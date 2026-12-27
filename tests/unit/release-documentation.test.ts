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
  });

  it('keeps merge and compatibility guidance aligned with evidence', () => {
    expect(contributing).toContain('Wait for green `all_ok`');
    expect(contributing).toContain('/issues/116');
    expect(contributing).toContain('/issues/118');
    expect(readme).not.toContain('Connect with any MCP client');
    expect(readme).toContain('not completed independent-client certification');
    expect(architecture).toContain('Current Verification Limits');
  });

  it('uses the corrected draw.io MCP implementation reference', () => {
    expect(changelog).toContain(
      '[PR #67](https://github.com/DevelApp-ai/DiagramEditor/pull/67)'
    );
    expect(changelog).not.toContain('end-to-end tests (#66)');
  });
});
