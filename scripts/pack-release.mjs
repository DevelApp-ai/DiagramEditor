#!/usr/bin/env node

import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync
} from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gunzipSync } from 'node:zlib';

const PACKAGE_MANDATORY_FILES = ['package.json', 'README.md', 'LICENSE'];
const REQUIRED_SOURCE_ENTRIES = [
  'package.json',
  'package-lock.json',
  'README.md',
  'LICENSE',
  'CHANGELOG.md',
  'src',
  'scripts',
  'tests',
  'tsconfig.json',
  'tsconfig.build.json'
];
const SOURCE_ENTRIES = [
  '.github',
  '.gitignore',
  '.nvmrc',
  'CHANGELOG.md',
  'LICENSE',
  'PRODUCTION_READINESS.md',
  'README.md',
  'audit-after.json',
  'audit-before.json',
  'docs',
  'eslint.config.js',
  'package.json',
  'package-lock.json',
  'scripts',
  'skills',
  'src',
  'tests',
  'tsconfig.json',
  'tsconfig.build.json',
  'vitest.config.ts'
];
const SKIPPED_DIRECTORIES = new Set(['.git', 'node_modules', 'coverage']);
const LIFECYCLE_SCRIPTS = ['prepare', 'preinstall', 'install', 'postinstall'];
const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, value) => {
  let crc = value;
  for (let bit = 0; bit < 8; bit += 1) {
    crc = (crc & 1) !== 0 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return crc >>> 0;
});

function comparePaths(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function portablePath(path) {
  return path.split(sep).join('/');
}

function validateRelativePath(path) {
  const normalized = portablePath(path).replace(/^\.\//, '').replace(/\/$/, '');
  if (
    !normalized ||
    normalized === '.' ||
    normalized === '..' ||
    isAbsolute(path) ||
    normalized.split('/').includes('..') ||
    normalized.includes('\\')
  ) {
    throw new Error(`Unsafe archive path: ${path}`);
  }
  return normalized;
}

function isCompiledTest(path) {
  return /(?:\.test|\.spec)\.(?:js|mjs|cjs|d\.ts)(?:\.map)?$/.test(path);
}

function collectEntry(root, entry, files, required, packageFiles) {
  const normalized = validateRelativePath(entry);
  const absolute = resolve(root, normalized);
  if (!existsSync(absolute)) {
    if (required) {
      throw new Error(`Required release input is missing: ${normalized}`);
    }
    return;
  }

  const visit = current => {
    const stat = lstatSync(current);
    if (stat.isSymbolicLink()) {
      throw new Error(`Symbolic links are not allowed in release archives: ${current}`);
    }
    const rel = portablePath(relative(root, current));
    if (stat.isDirectory()) {
      const entries = readdirSync(current, { withFileTypes: true })
        .sort((a, b) => comparePaths(a.name, b.name));
      for (const child of entries) {
        if (child.isDirectory() && SKIPPED_DIRECTORIES.has(child.name)) {
          continue;
        }
        visit(join(current, child.name));
      }
      return;
    }
    if (!stat.isFile()) {
      throw new Error(`Unsupported release input type: ${rel}`);
    }
    if (packageFiles && rel.startsWith('dist/') && isCompiledTest(rel)) {
      return;
    }
    files.add(rel);
  };

  visit(absolute);
}

function archiveBase(manifest) {
  if (typeof manifest.name !== 'string' ||
      !/^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/.test(manifest.name)) {
    throw new Error('package.json must contain a valid unscoped or scoped npm package name');
  }
  if (typeof manifest.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(manifest.version)) {
    throw new Error(`Release version must have the exact form X.Y.Z; received ${manifest.version}`);
  }
  return manifest.name.replace(/^@/, '').replace('/', '-');
}

function packageFiles(root, manifest) {
  if (typeof manifest.main !== 'string' || !manifest.main) {
    throw new Error('package.json must declare a compiled main entry point');
  }
  if (!Array.isArray(manifest.files)) {
    throw new Error('package.json must declare an explicit files whitelist');
  }
  const bins = Object.values(manifest.bin ?? {});
  if (bins.length !== 1 || typeof bins[0] !== 'string' || !bins[0]) {
    throw new Error('package.json must declare exactly one executable bin');
  }
  for (const script of LIFECYCLE_SCRIPTS) {
    if (manifest.scripts?.[script]) {
      throw new Error(`Remove the automatic ${script} lifecycle script before packing`);
    }
  }
  const entries = new Set([
    ...PACKAGE_MANDATORY_FILES,
    ...manifest.files,
    manifest.main,
    ...bins
  ]);
  const files = new Set();
  for (const entry of [...entries].sort(comparePaths)) {
    collectEntry(root, entry, files, true, true);
  }
  for (const required of [manifest.main, ...bins]) {
    const normalized = validateRelativePath(required);
    if (!files.has(normalized)) {
      throw new Error(`Compiled entry point is missing: ${normalized}. Run npm run build before packing`);
    }
  }
  const compiled = readFileSync(resolve(root, validateRelativePath(bins[0])), 'utf8');
  if (!compiled.startsWith('#!/usr/bin/env node\n')) {
    throw new Error(`Compiled bin entry must start with a Node shebang: ${bins[0]}`);
  }
  return [...files].sort(comparePaths);
}

function sourceFiles(root) {
  const files = new Set();
  for (const entry of SOURCE_ENTRIES) {
    collectEntry(root, entry, files, REQUIRED_SOURCE_ENTRIES.includes(entry), false);
  }
  return [...files].sort(comparePaths);
}

function writeString(header, offset, length, value) {
  const data = Buffer.from(value, 'utf8');
  if (data.length > length) {
    throw new Error(`Tar header field is too long: ${value}`);
  }
  data.copy(header, offset);
}

function writeOctal(header, offset, length, value) {
  const octal = value.toString(8);
  if (octal.length > length - 1) {
    throw new Error(`Tar numeric field is too large: ${value}`);
  }
  writeString(header, offset, length, octal.padStart(length - 1, '0') + '\0');
}

function readString(buffer, offset, length) {
  return buffer.subarray(offset, offset + length).toString('utf8').replace(/\0.*$/s, '');
}

function readOctal(buffer, offset, length) {
  const value = readString(buffer, offset, length).trim();
  return value ? Number.parseInt(value, 8) : 0;
}

function splitArchivePath(path) {
  if (Buffer.byteLength(path) <= 100) {
    return { name: path, prefix: '' };
  }
  const segments = path.split('/');
  for (let index = segments.length - 1; index > 0; index -= 1) {
    const name = segments.slice(index).join('/');
    const prefix = segments.slice(0, index).join('/');
    if (name && Buffer.byteLength(name) <= 100 && Buffer.byteLength(prefix) <= 155) {
      return { name, prefix };
    }
  }
  throw new Error(`Archive path exceeds ustar limits: ${path}`);
}

function tarHeader(path, size, type, mode) {
  const header = Buffer.alloc(512);
  const { name, prefix } = splitArchivePath(path);
  writeString(header, 0, 100, name);
  writeOctal(header, 100, 8, mode);
  writeOctal(header, 108, 8, 0);
  writeOctal(header, 116, 8, 0);
  writeOctal(header, 124, 12, size);
  writeOctal(header, 136, 12, 0);
  writeString(header, 148, 8, '        ');
  header[156] = type.charCodeAt(0);
  writeString(header, 257, 6, 'ustar\0');
  writeString(header, 263, 2, '00');
  writeOctal(header, 329, 8, 0);
  writeOctal(header, 337, 8, 0);
  writeString(header, 345, 155, prefix);
  let checksum = 0;
  for (const byte of header) {
    checksum += byte;
  }
  writeString(header, 148, 8, checksum.toString(8).padStart(6, '0') + '\0 ');
  return header;
}

function createTar(root, files, prefix, executableFiles) {
  const directories = new Set([prefix]);
  for (const rel of files) {
    const segments = `${prefix}/${rel}`.split('/');
    for (let index = 1; index < segments.length; index += 1) {
      directories.add(segments.slice(0, index).join('/'));
    }
  }
  const entries = [
    ...[...directories].map(path => ({
      path: `${path}/`,
      type: '5',
      mode: 0o755,
      data: Buffer.alloc(0)
    })),
    ...files.map(rel => ({
      path: `${prefix}/${rel}`,
      type: '0',
      mode: executableFiles.has(rel) ? 0o755 : 0o644,
      data: readFileSync(resolve(root, rel))
    }))
  ].sort((a, b) => comparePaths(a.path, b.path));

  const chunks = [];
  let length = 0;
  const append = data => {
    chunks.push(data);
    length += data.length;
  };
  for (const entry of entries) {
    append(tarHeader(entry.path, entry.data.length, entry.type, entry.mode));
    append(entry.data);
    const padding = (512 - (entry.data.length % 512)) % 512;
    if (padding > 0) {
      append(Buffer.alloc(padding));
    }
  }
  append(Buffer.alloc(1024));
  return Buffer.concat(chunks, length);
}

function crc32(data) {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function gzipStored(data) {
  const chunks = [Buffer.from([0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 0, 3])];
  let offset = 0;
  do {
    const length = Math.min(65535, data.length - offset);
    const final = offset + length === data.length;
    const header = Buffer.alloc(5);
    header[0] = final ? 1 : 0;
    header.writeUInt16LE(length, 1);
    header.writeUInt16LE((~length) & 0xffff, 3);
    chunks.push(header, data.subarray(offset, offset + length));
    offset += length;
  } while (offset < data.length);
  const trailer = Buffer.alloc(8);
  trailer.writeUInt32LE(crc32(data), 0);
  trailer.writeUInt32LE(data.length >>> 0, 4);
  chunks.push(trailer);
  return Buffer.concat(chunks);
}

function createArchive(root, files, prefix, executableFiles) {
  return gzipStored(createTar(root, files, prefix, executableFiles));
}

function deterministicArchive(root, files, prefix, executableFiles = new Set()) {
  const first = createArchive(root, files, prefix, executableFiles);
  const second = createArchive(root, files, prefix, executableFiles);
  if (!first.equals(second)) {
    throw new Error(`Archive is not deterministic: ${prefix}`);
  }
  return first;
}

function sha256(data) {
  return createHash('sha256').update(data).digest('hex');
}

export function extractTarGz(archive, destination) {
  const tar = gunzipSync(archive);
  const root = resolve(destination);
  mkdirSync(root, { recursive: true });
  const extracted = [];
  let offset = 0;
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512);
    if (header.every(byte => byte === 0)) {
      break;
    }
    const expectedChecksum = readOctal(header, 148, 8);
    let actualChecksum = 0;
    for (let index = 0; index < header.length; index += 1) {
      actualChecksum += index >= 148 && index < 156 ? 32 : header[index];
    }
    if (actualChecksum !== expectedChecksum) {
      throw new Error('Tar header checksum mismatch');
    }
    const size = readOctal(header, 124, 12);
    const mode = readOctal(header, 100, 8) & 0o777;
    const type = String.fromCharCode(header[156]);
    const name = readString(header, 0, 100);
    const prefix = readString(header, 345, 155);
    const rel = validateRelativePath(`${prefix ? `${prefix}/` : ''}${name}`);
    const target = resolve(root, rel);
    if (target !== root && !target.startsWith(`${root}${sep}`)) {
      throw new Error(`Archive path escapes the extraction directory: ${rel}`);
    }
    const dataStart = offset + 512;
    if (type === '5') {
      mkdirSync(target, { recursive: true });
      chmodSync(target, mode);
    } else if (type === '0' || type === '\0') {
      mkdirSync(resolve(target, '..'), { recursive: true });
      writeFileSync(target, tar.subarray(dataStart, dataStart + size));
      chmodSync(target, mode);
      extracted.push(rel);
    } else {
      throw new Error(`Unsupported tar entry type for ${rel}: ${type}`);
    }
    offset = dataStart + Math.ceil(size / 512) * 512;
  }
  return extracted;
}

export function packRelease(options = {}) {
  const root = resolve(options.root ?? process.cwd());
  const outDir = resolve(root, options.outDir ?? 'release-assets');
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const base = archiveBase(manifest);
  const packageName = `${base}-${manifest.version}.tgz`;
  const sourceName = `${base}-${manifest.version}-source.tar.gz`;
  const packedFiles = packageFiles(root, manifest);
  const packedSourceFiles = sourceFiles(root);
  const executableFiles = new Set(
    Object.values(manifest.bin ?? {}).map(file => validateRelativePath(file))
  );

  const archives = [
    {
      name: packageName,
      data: deterministicArchive(root, packedFiles, 'package', executableFiles)
    },
    {
      name: sourceName,
      data: deterministicArchive(root, packedSourceFiles, `${base}-${manifest.version}-source`)
    }
  ].sort((a, b) => comparePaths(a.name, b.name));

  mkdirSync(outDir, { recursive: true });
  const assets = archives.map(archive => {
    writeFileSync(join(outDir, archive.name), archive.data);
    return {
      name: archive.name,
      bytes: archive.data.length,
      sha256: sha256(archive.data)
    };
  });
  const checksums = assets.map(asset => `${asset.sha256}  ${asset.name}\n`).join('');
  writeFileSync(join(outDir, 'SHA256SUMS'), checksums);
  return { outDir, assets, checksums: 'SHA256SUMS' };
}

async function runCli() {
  const [outDir = 'release-assets'] = process.argv.slice(2);
  const result = packRelease({ root: process.cwd(), outDir });
  for (const asset of result.assets) {
    console.log(`${asset.sha256}  ${asset.name} (${asset.bytes} bytes)`);
  }
  console.log(`Wrote ${result.checksums} in ${result.outDir}`);
}

const isMain = process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  runCli().catch(error => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
