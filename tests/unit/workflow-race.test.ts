import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const ci = readFileSync(new URL('../../.github/workflows/ci.yml', import.meta.url), 'utf8');
const allOk = readFileSync(new URL('../../.github/workflows/all-ok.yml', import.meta.url), 'utf8');
const release = readFileSync(new URL('../../.github/workflows/release.yml', import.meta.url), 'utf8');

const qualityJobs = [
  'validate-z13a-linux',
  'validate-hosted',
  'audit-z13a-linux',
  'audit-hosted',
  'secret-scan-z13a-linux',
  'secret-scan-hosted'
];

function expectHostedFollowBeforeCheckout(yaml: string, jobName: string): void {
  const jobStart = yaml.indexOf(`  ${jobName}:`);
  const follow = yaml.indexOf('Follow the local lane', jobStart);
  const checkout = yaml.indexOf('- name: Checkout', jobStart);
  expect(jobStart).toBeGreaterThanOrEqual(0);
  expect(follow).toBeGreaterThan(jobStart);
  expect(checkout).toBeGreaterThan(follow);
}

function expectNoColumnZeroContinuation(yaml: string): void {
  for (const line of yaml.split(/\r?\n/)) {
    if (line === '' || /^\s/.test(line)) {
      continue;
    }
    expect(line).toMatch(/^(?:name:|on:|permissions:|jobs:|concurrency:|#)/);
  }
  expect(yaml).not.toContain('\t');
}

describe('local/hosted workflow contracts', () => {
  it('runs each quality suite as an explicit local/hosted pair', () => {
    for (const job of qualityJobs) {
      expect(ci).toContain(`  ${job}:`);
      expect(release).toContain(`  ${job}:`);
    }
    expect(ci).toContain('runs-on: [self-hosted, z13-a-linux]');
    expect(ci).toContain('runs-on: ubuntu-latest');
    expect(ci).toContain('push:\n    branches: [main]');
    expect(ci).not.toContain('  validate:\n');
    expect(ci).not.toContain('  audit:\n');
    expect(ci).not.toContain('  secret-scan:\n');
  });

  it('waits before hosted checkout and installation', () => {
    for (const job of ['validate-hosted', 'audit-hosted', 'secret-scan-hosted']) {
      expectHostedFollowBeforeCheckout(ci, job);
      expectHostedFollowBeforeCheckout(release, job);
    }
    expectHostedFollowBeforeCheckout(allOk, 'reconcile-hosted');
    expectHostedFollowBeforeCheckout(release, 'release-hosted');
  });

  it('replaces the placeholder with a local-primary reconciler pair', () => {
    expect(allOk).toContain('  reconcile-z13a-linux:');
    expect(allOk).toContain('  reconcile-hosted:');
    expect(allOk).toContain('node scripts/all-ok-reconciler.mjs');
    expect(allOk).not.toContain('placeholder');
  });

  it('gates idempotent publication on hosted needs plus local pair polling', () => {
    for (const job of ['release-z13a-linux', 'release-hosted']) {
      expect(release).toContain(`  ${job}:`);
    }
    expect(release).toContain(
      'needs: [validate-hosted, audit-hosted, secret-scan-hosted]'
    );
    expect(release).toContain('node scripts/ci-gate.mjs');
    expect(release).toContain('node scripts/release-notes.mjs');
    expect(release).toContain('node scripts/publish-release.mjs notes.md release-assets');
    expect(release).not.toContain('gh release create');
    expect(release).not.toContain('actions/upload-artifact');
  });

  it('packs and smokes both distribution forms before notes and asset publication', () => {
    for (const yaml of [ci, release]) {
      expect(yaml.match(/node scripts\/pack-release\.mjs release-assets/g)).toHaveLength(
        yaml === ci ? 2 : 4
      );
      expect(yaml.match(/node scripts\/smoke-packed-release\.mjs release-assets/g)).toHaveLength(
        yaml === ci ? 2 : 4
      );
    }
    for (const job of ['release-z13a-linux', 'release-hosted']) {
      const jobStart = release.indexOf(`  ${job}:`);
      const gate = release.indexOf('Verify the full release gate', jobStart);
      const install = release.indexOf('- name: Install', gate);
      const build = release.indexOf('- name: Build', install);
      const pack = release.indexOf('Pack deterministic release artifacts', build);
      const smoke = release.indexOf('Smoke clean source and npm installations', pack);
      const notes = release.indexOf('Extract notes from the exact version section', smoke);
      const publish = release.indexOf('Create or verify the single GitHub release and upload assets', notes);
      expect(jobStart).toBeGreaterThanOrEqual(0);
      expect(gate).toBeGreaterThan(jobStart);
      expect(install).toBeGreaterThan(gate);
      expect(build).toBeGreaterThan(install);
      expect(pack).toBeGreaterThan(build);
      expect(smoke).toBeGreaterThan(pack);
      expect(notes).toBeGreaterThan(smoke);
      expect(publish).toBeGreaterThan(notes);
    }
  });

  it('finalizes Actions workflow completions as well as third-party check runs', () => {
    expect(allOk).toContain('  check_run:\n    types: [completed]');
    expect(allOk).toContain(
      '  workflow_run:\n    workflows: ["CI", "CodeQL - Code Quality"]\n    types: [completed]'
    );
  });

  it('peels annotated tags before release gate evaluation and publication', () => {
    for (const job of ['release-z13a-linux', 'release-hosted']) {
      const jobStart = release.indexOf(`  ${job}:`);
      const resolve = release.indexOf('Resolve the tagged commit', jobStart);
      const gate = release.indexOf('Verify the full release gate', jobStart);
      expect(jobStart).toBeGreaterThanOrEqual(0);
      expect(resolve).toBeGreaterThan(jobStart);
      expect(gate).toBeGreaterThan(resolve);
    }
    expect(
      release.match(/RELEASE_COMMIT_SHA=\$\(git rev-parse 'HEAD\^\{commit\}'\)/g)
    ).toHaveLength(2);

    const gateScript = readFileSync(new URL('../../scripts/ci-gate.mjs', import.meta.url), 'utf8');
    const publishScript = readFileSync(
      new URL('../../scripts/publish-release.mjs', import.meta.url),
      'utf8'
    );
    for (const script of [gateScript, publishScript]) {
      expect(script).toContain('process.env.RELEASE_COMMIT_SHA ?? process.env.GITHUB_SHA');
    }
  });

  it('resolves event-specific secret-scan ranges instead of scanning main against itself', () => {
    for (const yaml of [ci, release]) {
      expect(yaml).not.toContain('base: main\n          head: HEAD');
      expect(yaml.match(/- name: Resolve the secret-scan range/g)).toHaveLength(2);
      expect(yaml.match(/run: bash scripts\/resolve-scan-range\.sh/g)).toHaveLength(2);
      expect(yaml.match(/base: \$\{\{ steps\.range\.outputs\.base \}\}/g)).toHaveLength(2);
      expect(yaml.match(/head: \$\{\{ steps\.range\.outputs\.head \}\}/g)).toHaveLength(2);
      expect(yaml.match(/fetch-depth: 0/g)).toHaveLength(2);
      expect(yaml).toContain('PR_BASE: ${{ github.event.pull_request.base.sha }}');
      expect(yaml).toContain('PR_HEAD: ${{ github.event.pull_request.head.sha }}');
      expect(yaml).toContain('PUSH_BEFORE: ${{ github.event.before }}');
      expect(yaml).toContain('PUSH_AFTER: ${{ github.event.after }}');
    }
  });

  it('keeps literal blocks indented and avoids silent column-zero YAML termination', () => {
    for (const yaml of [ci, allOk, release]) {
      expectNoColumnZeroContinuation(yaml);
    }
  });

  it('isolates reconciler concurrency by head sha for every event source', () => {
    expect(allOk).toContain(
      '  group: all-ok-reconcile-${{ github.event.pull_request.head.sha || github.event.check_run.check_suite.head_sha || github.event.workflow_run.head_sha || github.sha }}'
    );
    expect(allOk).not.toContain('  group: all-ok-reconcile\n');
  });
});
