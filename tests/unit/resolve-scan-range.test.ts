import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const script = fileURLToPath(
  new URL('../../scripts/resolve-scan-range.sh', import.meta.url)
);
const zeroSha = '0'.repeat(40);

function git(cwd: string, args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
}

function commit(cwd: string, contents: string, message: string): string {
  writeFileSync(join(cwd, 'fixture.txt'), contents);
  git(cwd, ['add', 'fixture.txt']);
  git(cwd, ['commit', '--quiet', '-m', message]);
  return git(cwd, ['rev-parse', 'HEAD']);
}

function withRepo(
  run: (cwd: string, first: string, second: string) => void
): void {
  const cwd = mkdtempSync(join(tmpdir(), 'resolve-scan-range-'));
  try {
    git(cwd, ['init', '--quiet']);
    git(cwd, ['config', 'user.email', 'ci@example.invalid']);
    git(cwd, ['config', 'user.name', 'CI Test']);
    git(cwd, ['config', 'commit.gpgsign', 'false']);
    const first = commit(cwd, 'first\n', 'first');
    const second = commit(cwd, 'second\n', 'second');
    run(cwd, first, second);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

function resolve(
  cwd: string,
  githubSha: string,
  env: Record<string, string>
): Record<string, string> {
  const output = join(cwd, 'github-output');
  writeFileSync(output, '');
  execFileSync('bash', [script], {
    cwd,
    env: {
      ...process.env,
      GITHUB_OUTPUT: output,
      GITHUB_SHA: githubSha,
      ...env
    },
    encoding: 'utf8'
  });
  return Object.fromEntries(
    readFileSync(output, 'utf8')
      .trim()
      .split('\n')
      .map(line => {
        const separator = line.indexOf('=');
        return [line.slice(0, separator), line.slice(separator + 1)];
      })
  );
}

describe('resolve-scan-range', () => {
  it('uses the exact pull-request base and head', () => {
    withRepo((cwd, first, second) => {
      expect(
        resolve(cwd, second, {
          EVENT_NAME: 'pull_request',
          PR_BASE: first,
          PR_HEAD: second
        })
      ).toEqual({ base: first, head: second });
    });
  });

  it('uses the push before and after commits', () => {
    withRepo((cwd, first, second) => {
      expect(
        resolve(cwd, second, {
          EVENT_NAME: 'push',
          PUSH_BEFORE: first,
          PUSH_AFTER: second
        })
      ).toEqual({ base: first, head: second });
    });
  });

  it('falls back to full history when base and head are identical', () => {
    withRepo((cwd, _first, second) => {
      expect(
        resolve(cwd, second, {
          EVENT_NAME: 'push',
          PUSH_BEFORE: second,
          PUSH_AFTER: second
        })
      ).toEqual({ base: '', head: second });
    });
  });

  it('falls back to full history when the base is unavailable', () => {
    withRepo((cwd, _first, second) => {
      expect(
        resolve(cwd, second, {
          EVENT_NAME: 'push',
          PUSH_BEFORE: zeroSha,
          PUSH_AFTER: second
        })
      ).toEqual({ base: '', head: second });
    });
  });

  it('peels annotated tag objects to their commits', () => {
    withRepo((cwd, first, second) => {
      git(cwd, ['tag', '-a', 'v1.2.3', '-m', 'v1.2.3', second]);
      const tagObject = git(cwd, ['rev-parse', 'v1.2.3']);
      expect(tagObject).not.toBe(second);
      expect(
        resolve(cwd, tagObject, {
          EVENT_NAME: 'push',
          PUSH_BEFORE: first,
          PUSH_AFTER: tagObject
        })
      ).toEqual({ base: first, head: second });
    });
  });

  it('fails closed when the head is not a commit', () => {
    withRepo((cwd, first, second) => {
      expect(() =>
        resolve(cwd, second, {
          EVENT_NAME: 'push',
          PUSH_BEFORE: first,
          PUSH_AFTER: zeroSha
        })
      ).toThrow();
    });
  });
});
