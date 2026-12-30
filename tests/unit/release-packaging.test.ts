import { createHash } from 'node:crypto';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { extractTarGz, packRelease } from '../../scripts/pack-release.mjs';
import { smokeInstalledServer } from '../../scripts/smoke-packed-release.mjs';

const temporaryDirectories: string[] = [];

function temporaryDirectory(): string {
  const directory = mkdtempSync(join(tmpdir(), 'diagrameditor-packaging-test-'));
  temporaryDirectories.push(directory);
  return directory;
}

function write(root: string, path: string, content: string): void {
  const destination = join(root, path);
  mkdirSync(dirname(destination), { recursive: true });
  writeFileSync(destination, content);
}

function fixture(): string {
  const root = temporaryDirectory();
  const manifest = {
    name: 'diagrameditor',
    version: '1.0.0',
    type: 'module',
    main: 'dist/src/index.js',
    bin: { diagrameditor: 'dist/src/server/main.js' },
    files: [
      'dist/src',
      'docs',
      'skills/diagrameditor',
      'CHANGELOG.md',
      'PRODUCTION_READINESS.md'
    ],
    scripts: { start: 'node dist/src/server/main.js' }
  };
  write(root, 'package.json', JSON.stringify(manifest, null, 2) + '\n');
  write(root, 'package-lock.json', '{"name":"diagrameditor","version":"1.0.0","lockfileVersion":3,"packages":{}}\n');
  write(root, 'README.md', '# Fixture\n');
  write(root, 'LICENSE', 'MIT\n');
  write(root, 'CHANGELOG.md', '# Changelog\n');
  write(root, 'PRODUCTION_READINESS.md', '# Readiness\n');
  write(root, 'tsconfig.json', '{}\n');
  write(root, 'tsconfig.build.json', '{}\n');
  write(root, 'vitest.config.ts', 'export default {};\n');
  write(root, 'eslint.config.js', 'export default [];\n');
  write(root, '.gitignore', 'node_modules/\ndist/\n');
  write(root, '.nvmrc', '22\n');
  write(root, 'audit-before.json', '{}\n');
  write(root, 'audit-after.json', '{}\n');
  write(root, '.github/workflows/ci.yml', 'name: CI\n');
  write(root, 'docs/RELEASE.md', '# Release\n');
  write(root, 'skills/diagrameditor/SKILL.md', '# Skill\n');
  write(root, 'src/index.ts', 'export const value = 1;\n');
  write(root, 'scripts/tool.mjs', 'console.log("tool");\n');
  write(root, 'tests/unit/example.test.ts', 'import { it } from "vitest";\n');
  write(root, 'dist/src/index.js', 'export const value = 1;\n');
  write(root, 'dist/src/server/main.js', '#!/usr/bin/env node\nconsole.log("server");\n');
  write(root, 'dist/src/persistence/example.integration.test.js', 'throw new Error("test");\n');
  write(root, 'dist/src/persistence/example.integration.test.d.ts', 'export {};\n');
  write(root, 'node_modules/junk/index.js', 'throw new Error("junk");\n');
  return root;
}

type TarEntry = {
  name: string;
  mode: number;
  uid: number;
  gid: number;
  mtime: number;
  type: string;
  data: Buffer;
};

function tarEntries(archive: Buffer): TarEntry[] {
  const tar = gunzipSync(archive);
  const entries: TarEntry[] = [];
  let offset = 0;
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    if (header.every(byte => byte === 0)) {
      break;
    }
    const text = (start: number, length: number): string =>
      header.subarray(start, start + length).toString('utf8').replace(/\0.*$/s, '').trim();
    const size = Number.parseInt(text(124, 12), 8);
    const name = text(0, 100);
    const prefix = text(345, 155);
    const dataStart = offset + 512;
    entries.push({
      name: prefix ? `${prefix}/${name}` : name,
      mode: Number.parseInt(text(100, 8), 8),
      uid: Number.parseInt(text(108, 8), 8),
      gid: Number.parseInt(text(116, 8), 8),
      mtime: Number.parseInt(text(136, 12), 8),
      type: String.fromCharCode(header[156]),
      data: tar.subarray(dataStart, dataStart + size)
    });
    offset = dataStart + Math.ceil(size / 512) * 512;
  }
  return entries;
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true });
  }
});

describe('deterministic release packing', () => {
  it('creates identical archives across directories with normalized metadata and checksums', () => {
    const root = fixture();
    const otherRoot = fixture();
    const first = packRelease({ root, outDir: 'out-one' });
    const second = packRelease({ root: otherRoot, outDir: 'out-two' });
    expect(second.assets).toEqual(first.assets);
    expect(first.assets.map(asset => asset.name)).toEqual([
      'diagrameditor-1.0.0-source.tar.gz',
      'diagrameditor-1.0.0.tgz'
    ]);
    for (const asset of first.assets) {
      const firstBytes = readFileSync(join(root, 'out-one', asset.name));
      const secondBytes = readFileSync(join(otherRoot, 'out-two', asset.name));
      expect(firstBytes.equals(secondBytes)).toBe(true);
      expect(firstBytes.readUInt32LE(4)).toBe(0);
      expect(firstBytes[9]).toBe(3);
      expect(createHash('sha256').update(firstBytes).digest('hex')).toBe(asset.sha256);
      for (const entry of tarEntries(firstBytes)) {
        expect(entry.uid).toBe(0);
        expect(entry.gid).toBe(0);
        expect(entry.mtime).toBe(0);
      }
    }
    expect(readFileSync(join(root, 'out-one/SHA256SUMS'), 'utf8')).toBe(
      readFileSync(join(otherRoot, 'out-two/SHA256SUMS'), 'utf8')
    );

    const packed = tarEntries(readFileSync(join(root, 'out-one/diagrameditor-1.0.0.tgz')));
    const packedNames = packed.map(entry => entry.name);
    for (const required of [
      'package/package.json',
      'package/README.md',
      'package/LICENSE',
      'package/CHANGELOG.md',
      'package/PRODUCTION_READINESS.md',
      'package/docs/RELEASE.md',
      'package/skills/diagrameditor/SKILL.md',
      'package/dist/src/index.js',
      'package/dist/src/server/main.js'
    ]) {
      expect(packedNames).toContain(required);
    }
    expect(packedNames.some(name => name.includes('.test.'))).toBe(false);
    expect(packedNames.some(name => name.includes('node_modules'))).toBe(false);
    expect(packedNames.some(name => name.includes('scripts/tool.mjs'))).toBe(false);
    expect(packed.find(entry => entry.name === 'package/dist/src/server/main.js')?.mode).toBe(0o755);
    expect(packed.find(entry => entry.name === 'package/dist/src/index.js')?.mode).toBe(0o644);

    const source = tarEntries(readFileSync(join(root, 'out-one/diagrameditor-1.0.0-source.tar.gz')));
    const sourceNames = source.map(entry => entry.name);
    expect(sourceNames).toContain('diagrameditor-1.0.0-source/src/index.ts');
    expect(sourceNames).toContain('diagrameditor-1.0.0-source/tests/unit/example.test.ts');
    expect(sourceNames).toContain('diagrameditor-1.0.0-source/scripts/tool.mjs');
    expect(sourceNames).toContain('diagrameditor-1.0.0-source/.github/workflows/ci.yml');
    expect(sourceNames.some(name => name.includes('/dist/'))).toBe(false);
    expect(sourceNames.some(name => name.includes('/node_modules/'))).toBe(false);

    const extraction = join(root, 'extracted');
    const extracted = extractTarGz(
      readFileSync(join(root, 'out-one/diagrameditor-1.0.0-source.tar.gz')),
      extraction
    );
    expect(extracted).toContain('diagrameditor-1.0.0-source/src/index.ts');
    expect(readFileSync(join(extraction, 'diagrameditor-1.0.0-source/src/index.ts'), 'utf8')).toBe(
      'export const value = 1;\n'
    );
  });

  it('refuses to pack a missing compiled bin or an automatic install lifecycle', () => {
    const missing = fixture();
    rmSync(join(missing, 'dist/src/server/main.js'));
    expect(() => packRelease({ root: missing, outDir: 'out' })).toThrow(/missing/i);

    const lifecycle = fixture();
    const manifestPath = join(lifecycle, 'package.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
      scripts: Record<string, string>;
    };
    manifest.scripts.prepare = 'node scripts/install-hooks.mjs';
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
    expect(() => packRelease({ root: lifecycle, outDir: 'out' })).toThrow(/automatic prepare/);
  });

  it('rejects unsafe archive paths and package names', () => {
    const root = fixture();
    const manifestPath = join(root, 'package.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
      name: string;
      files: string[];
    };
    manifest.files = ['../outside'];
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
    expect(() => packRelease({ root, outDir: 'out' })).toThrow(/Unsafe archive path/);

    manifest.files = [];
    manifest.name = '../outside';
    writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
    expect(() => packRelease({ root, outDir: 'out' })).toThrow(/valid unscoped or scoped npm package name/);
  });
});

describe('installed server smoke client', () => {
  it('checks initialize and the exact tools list over stdio', async () => {
    const root = temporaryDirectory();
    const tools = [
      'create_diagram',
      'add_node',
      'add_edge',
      'validate_diagram',
      'export_json',
      'import_json',
      'export_drawio',
      'import_drawio'
    ];
    write(root, 'fake-server.mjs', `
import { createInterface } from 'node:readline';
const lines = createInterface({ input: process.stdin });
lines.on('line', line => {
  const message = JSON.parse(line);
  const result = message.method === 'initialize'
    ? { protocolVersion: '2025-06-18', serverInfo: { name: 'diagrameditor', version: '1.0.0' } }
    : { tools: ${JSON.stringify(tools)}.map(name => ({ name, inputSchema: { type: 'object' } })) };
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: message.id, result }) + '\\n');
});
process.on('SIGTERM', () => process.exit(0));
`);
    const result = await smokeInstalledServer({
      command: process.execPath,
      args: [join(root, 'fake-server.mjs')],
      cwd: root,
      expectedVersion: '1.0.0'
    });
    expect(result.version).toBe('1.0.0');
    expect(result.tools).toEqual(tools);
    await expect(smokeInstalledServer({
      command: process.execPath,
      args: [join(root, 'fake-server.mjs')],
      cwd: root,
      expectedVersion: '9.9.9'
    })).rejects.toThrow(/Unexpected initialize result/);
  });
});
