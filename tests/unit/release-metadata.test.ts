import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { extractReleaseNotes } from '../../scripts/release-notes.mjs';

function readProjectFile(path: string): string {
  return readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
}

const manifest = JSON.parse(readProjectFile('package.json')) as { version: string };
const lockfile = JSON.parse(readProjectFile('package-lock.json')) as {
  version: string;
  packages: Record<string, { version?: string }>;
};
const serverSource = readProjectFile('src/mcp/server.ts');
const changelog = readProjectFile('CHANGELOG.md');

describe('1.0.0 release metadata', () => {
  it('aligns the manifest, lockfile, and MCP server version', () => {
    expect(manifest.version).toBe('1.0.0');
    expect(lockfile.version).toBe(manifest.version);
    expect(lockfile.packages['']?.version).toBe(manifest.version);
    expect(serverSource).toContain(
      `export const SERVER_VERSION = '${manifest.version}';`
    );
  });

  it('extracts notes from the real dated 1.0.0 section only', () => {
    expect(changelog).toContain('## 1.0.0 - 2026-12-27');
    const notes = extractReleaseNotes(changelog, 'v1.0.0');
    expect(notes).toContain('MCP tools `export_drawio` and `import_drawio`');
    expect(notes).toContain('Release automation:');
    expect(notes).not.toContain('six editor tools');
    expect(notes).not.toContain('LICENSE (ISC)');
    expect(notes).not.toContain('## [Unreleased]');
    expect(notes).not.toContain('## 0.1.0');
  });

  it('moves all current entries out of Unreleased', () => {
    const unreleased = changelog.split('## [Unreleased]')[1]?.split('\n## ')[0];
    expect(unreleased?.trim()).toBe('');
  });
});
