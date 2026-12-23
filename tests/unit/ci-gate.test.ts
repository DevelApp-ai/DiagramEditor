import { describe, expect, it } from 'vitest';
import {
  CODEQL_CHECK,
  RACE_PAIRS,
  classifyChecks,
  type CheckRun
} from '../../scripts/ci-gate.mjs';

let nextId = 1;

function check(
  name: string,
  conclusion = 'success',
  status = 'completed'
): CheckRun {
  return {
    id: nextId++,
    name,
    status,
    conclusion: status === 'completed' ? conclusion : null
  };
}

function greenChecks(): CheckRun[] {
  return [
    check(CODEQL_CHECK),
    ...RACE_PAIRS.flatMap(pair => [
      check(pair.local),
      check(pair.hosted, 'cancelled')
    ])
  ];
}

function replacePair(
  runs: CheckRun[],
  pairName: string,
  local: CheckRun,
  hosted: CheckRun
): CheckRun[] {
  const pair = RACE_PAIRS.find(candidate => candidate.name === pairName);
  if (!pair) {
    throw new Error(`Unknown pair ${pairName}`);
  }
  return [
    ...runs.filter(run => run.name !== pair.local && run.name !== pair.hosted),
    local,
    hosted
  ];
}

describe('race-aware CI gate', () => {
  it('passes when every local lane succeeds and hosted lanes stand down', () => {
    const result = classifyChecks(greenChecks(), { includeUnknown: true });
    expect(result.state).toBe('success');
  });

  it('absorbs hosted budget failure when local lanes succeed', () => {
    const runs = greenChecks().map(run =>
      run.name.endsWith('-hosted') ? { ...run, conclusion: 'failure' } : run
    );
    expect(classifyChecks(runs).state).toBe('success');
  });

  it('accepts hosted success when a local lane fails', () => {
    const pair = RACE_PAIRS[0];
    const runs = replacePair(
      greenChecks(),
      pair.name,
      check(pair.local, 'failure'),
      check(pair.hosted, 'success')
    );
    expect(classifyChecks(runs).state).toBe('success');
  });

  it('fails only when both lanes reach terminal non-success', () => {
    const pair = RACE_PAIRS[1];
    const runs = replacePair(
      greenChecks(),
      pair.name,
      check(pair.local, 'failure'),
      check(pair.hosted, 'failure')
    );
    const result = classifyChecks(runs);
    expect(result.state).toBe('failure');
    expect(result.description).toContain('audit');
  });

  it('stays pending when one lane failed and its sibling is queued', () => {
    const pair = RACE_PAIRS[0];
    const runs = replacePair(
      greenChecks(),
      pair.name,
      check(pair.local, 'success', 'queued'),
      check(pair.hosted, 'failure')
    );
    expect(classifyChecks(runs).state).toBe('pending');
  });

  it('does not pass vacuously when checks or CodeQL are missing', () => {
    expect(classifyChecks([]).state).toBe('pending');
    const withoutCodeql = greenChecks().filter(run => run.name !== CODEQL_CHECK);
    expect(classifyChecks(withoutCodeql).state).toBe('pending');
  });

  it('fails when CodeQL fails', () => {
    const runs = greenChecks().filter(run => run.name !== CODEQL_CHECK);
    runs.push(check(CODEQL_CHECK, 'failure'));
    expect(classifyChecks(runs).state).toBe('failure');
  });

  it('uses the newest duplicate check run instead of an older green run', () => {
    const pair = RACE_PAIRS[0];
    const runs = replacePair(
      greenChecks(),
      pair.name,
      check(pair.local, 'success'),
      check(pair.hosted, 'failure')
    );
    runs.push(check(pair.local, 'failure'));
    expect(classifyChecks(runs).state).toBe('failure');
  });

  it('includes unexpected PR checks but ignores release publishers in release mode', () => {
    const extraFailure = check('unexpected-check', 'failure');
    expect(
      classifyChecks([...greenChecks(), extraFailure], { includeUnknown: true }).state
    ).toBe('failure');
    expect(
      classifyChecks([...greenChecks(), extraFailure], { includeUnknown: false }).state
    ).toBe('success');
  });

  it('caps status descriptions at GitHub\'s 140-character limit', () => {
    const runs = [
      ...greenChecks(),
      ...Array.from({ length: 20 }, (_, index) =>
        check(`unexpected-very-long-check-name-${index}`, 'failure')
      )
    ];
    const result = classifyChecks(runs, { includeUnknown: true });
    expect(result.description.length).toBeLessThanOrEqual(140);
  });
});
