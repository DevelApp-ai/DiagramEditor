import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { extractReleaseNotes } from '../../scripts/release-notes.mjs';

function readProjectFile(path: string): string {
  return readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
}

const manifest = JSON.parse(readProjectFile('package.json')) as {
  version: string;
  main: string;
  bin: Record<string, string>;
  files: string[];
  publishConfig: { access: string };
  scripts: Record<string, string>;
};
const lockfile = JSON.parse(readProjectFile('package-lock.json')) as {
  version: string;
  packages: Record<string, { version?: string; bin?: Record<string, string> }>;
};
const serverSource = readProjectFile('src/mcp/server.ts');
const serverEntrypoint = readProjectFile('src/server/main.ts');
const buildConfig = readProjectFile('tsconfig.build.json');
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

  it('declares an installable bin and an explicit runtime file whitelist', () => {
    expect(manifest.main).toBe('dist/src/index.js');
    expect(manifest.bin).toEqual({ diagrameditor: 'dist/src/server/main.js' });
    expect(lockfile.packages['']?.bin).toEqual(manifest.bin);
    expect(manifest.files).toEqual([
      'dist/src',
      'docs',
      'skills/diagrameditor',
      'CHANGELOG.md',
      'PRODUCTION_READINESS.md'
    ]);
    expect(manifest.publishConfig.access).toBe('public');
    expect(serverEntrypoint.startsWith('#!/usr/bin/env node\n')).toBe(true);
    for (const lifecycle of ['prepare', 'preinstall', 'install', 'postinstall']) {
      expect(manifest.scripts[lifecycle]).toBeUndefined();
    }
  });

  it('builds runtime output without compiling test files into the package', () => {
    const config = JSON.parse(buildConfig) as {
      compilerOptions: { types: string[] };
      include: string[];
      exclude: string[];
    };
    expect(config.compilerOptions.types).toEqual(['node']);
    expect(config.include).toEqual(['src']);
    expect(config.exclude).toContain('src/**/*.integration.test.ts');
    expect(manifest.scripts.build).toBe(
      'node scripts/clean-dist.mjs && tsc -p tsconfig.build.json'
    );
    expect(manifest.scripts['pack:release']).toBe('node scripts/pack-release.mjs');
    expect(manifest.scripts['smoke:release']).toBe('node scripts/smoke-packed-release.mjs');
  });
});
