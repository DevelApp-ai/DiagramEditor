#!/usr/bin/env node

import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
  mkdirSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { extractTarGz } from './pack-release.mjs';

const EXPECTED_TOOLS = [
  'create_diagram',
  'add_node',
  'add_edge',
  'validate_diagram',
  'export_json',
  'import_json',
  'export_drawio',
  'import_drawio'
];

function run(command, args, cwd, timeout = 180000) {
  try {
    return execFileSync(command, args, {
      cwd,
      timeout,
      maxBuffer: 16 * 1024 * 1024,
      env: {
        ...process.env,
        npm_config_audit: 'false',
        npm_config_fund: 'false',
        npm_config_update_notifier: 'false'
      },
      stdio: ['ignore', 'pipe', 'pipe']
    });
  } catch (error) {
    const detail = error && typeof error === 'object'
      ? `${error.stdout ?? ''}${error.stderr ?? ''}`.trim()
      : '';
    throw new Error(`Command failed in ${cwd}: ${command} ${args.join(' ')}\n${detail}`, {
      cause: error
    });
  }
}

function verifyChecksums(assetDir, expectedNames) {
  const checksumPath = join(assetDir, 'SHA256SUMS');
  const lines = readFileSync(checksumPath, 'utf8').trim().split(/\r?\n/);
  const entries = new Map();
  for (const line of lines) {
    const match = /^([0-9a-f]{64})  ([^/\\]+)$/.exec(line);
    if (!match) {
      throw new Error(`Invalid SHA256SUMS line: ${line}`);
    }
    entries.set(match[2], match[1]);
  }
  for (const name of expectedNames) {
    const expected = entries.get(name);
    if (!expected) {
      throw new Error(`SHA256SUMS does not list ${name}`);
    }
    const actual = createHash('sha256')
      .update(readFileSync(join(assetDir, name)))
      .digest('hex');
    if (actual !== expected) {
      throw new Error(`Checksum mismatch for ${name}: expected ${expected}, received ${actual}`);
    }
  }
}

function assertNoCompiledTests(directory) {
  const pending = [directory];
  while (pending.length > 0) {
    const current = pending.pop();
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) {
        pending.push(path);
      } else if (/(?:\.test|\.spec)\.(?:js|mjs|cjs|d\.ts)(?:\.map)?$/.test(entry.name)) {
        throw new Error(`Compiled test leaked into the packed artifact: ${path}`);
      }
    }
  }
}

export async function smokeInstalledServer(options) {
  const { command, args = [], cwd, expectedVersion } = options;
  const child = spawn(command, args, {
    cwd,
    stdio: ['pipe', 'pipe', 'pipe'],
    env: process.env
  });
  const pending = new Map();
  let stderr = '';
  let nextId = 0;
  child.stderr.on('data', chunk => {
    stderr += String(chunk);
  });
  child.on('error', error => {
    for (const entry of pending.values()) {
      entry.reject(error);
    }
    pending.clear();
  });
  const lines = createInterface({ input: child.stdout });
  lines.on('line', line => {
    if (!line.trim()) {
      return;
    }
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      for (const entry of pending.values()) {
        entry.reject(new Error(`Server returned non-JSON output: ${line}`));
      }
      pending.clear();
      return;
    }
    const entry = pending.get(message.id);
    if (entry) {
      pending.delete(message.id);
      clearTimeout(entry.timer);
      entry.resolve(message);
    }
  });

  const request = (method, params) => new Promise((resolveRequest, rejectRequest) => {
    const id = ++nextId;
    const timer = setTimeout(() => {
      pending.delete(id);
      rejectRequest(new Error(`Timed out waiting for ${method}. stderr: ${stderr}`));
    }, 15000);
    pending.set(id, { resolve: resolveRequest, reject: rejectRequest, timer });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });

  try {
    const initialized = await request('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'packed-release-smoke', version: '1.0.0' }
    });
    if (initialized.error) {
      throw new Error(`initialize failed: ${JSON.stringify(initialized.error)}`);
    }
    const serverInfo = initialized.result?.serverInfo;
    if (initialized.result?.protocolVersion !== '2025-06-18' ||
        serverInfo?.name !== 'diagrameditor' ||
        serverInfo?.version !== expectedVersion) {
      throw new Error(`Unexpected initialize result: ${JSON.stringify(initialized.result)}`);
    }

    const listed = await request('tools/list', {});
    if (listed.error) {
      throw new Error(`tools/list failed: ${JSON.stringify(listed.error)}`);
    }
    const names = listed.result?.tools?.map(tool => tool.name);
    if (JSON.stringify(names) !== JSON.stringify(EXPECTED_TOOLS)) {
      throw new Error(`Unexpected tools/list result: ${JSON.stringify(listed.result)}`);
    }
    return { version: serverInfo.version, tools: names };
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      const exited = new Promise(resolveExit => child.once('close', resolveExit));
      child.kill('SIGTERM');
      let timer;
      await Promise.race([
        exited,
        new Promise(resolveWait => {
          timer = setTimeout(resolveWait, 5000);
        })
      ]);
      clearTimeout(timer);
      if (child.exitCode === null && child.signalCode === null) {
        child.kill('SIGKILL');
      }
    }
    lines.close();
    for (const entry of pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(new Error(`Server exited before answering. stderr: ${stderr}`));
    }
    pending.clear();
  }
}

export async function smokePackedRelease(options = {}) {
  const root = resolve(options.root ?? process.cwd());
  const assetDir = resolve(root, options.assetDir ?? 'release-assets');
  const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  if (typeof manifest.name !== 'string' ||
      !/^(?:@[a-z0-9._-]+\/)?[a-z0-9._-]+$/.test(manifest.name) ||
      typeof manifest.version !== 'string' ||
      !/^\d+\.\d+\.\d+$/.test(manifest.version)) {
    throw new Error('The release manifest has an invalid package name or version');
  }
  const base = manifest.name.replace(/^@/, '').replace('/', '-');
  const packageName = `${base}-${manifest.version}.tgz`;
  const sourceName = `${base}-${manifest.version}-source.tar.gz`;
  verifyChecksums(assetDir, [packageName, sourceName]);

  const temporary = mkdtempSync(join(tmpdir(), 'diagrameditor-release-smoke-'));
  try {
    const consumer = join(temporary, 'consumer');
    mkdirSync(consumer, { recursive: true });
    writeFileSync(join(consumer, 'package.json'), JSON.stringify({
      name: 'diagrameditor-clean-consumer',
      version: '0.0.0',
      private: true
    }, null, 2) + '\n');
    const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    run(npm, [
      'install',
      '--no-audit',
      '--no-fund',
      '--save-exact',
      join(assetDir, packageName)
    ], consumer);

    const installedRoot = join(consumer, 'node_modules', manifest.name);
    const installedManifest = JSON.parse(
      readFileSync(join(installedRoot, 'package.json'), 'utf8')
    );
    if (installedManifest.version !== manifest.version) {
      throw new Error(`Installed version ${installedManifest.version} does not match ${manifest.version}`);
    }
    for (const required of ['README.md', 'LICENSE', 'dist/src/index.js', 'dist/src/server/main.js']) {
      if (!existsSync(join(installedRoot, required))) {
        throw new Error(`Packed artifact is missing ${required}`);
      }
    }
    assertNoCompiledTests(join(installedRoot, 'dist'));
    const binNames = Object.keys(manifest.bin ?? {});
    if (binNames.length !== 1) {
      throw new Error('The release manifest must expose exactly one executable bin');
    }
    const bin = join(consumer, 'node_modules', '.bin', binNames[0]);
    const packed = await smokeInstalledServer({
      command: bin,
      cwd: consumer,
      expectedVersion: manifest.version
    });
    console.log(`npm tarball smoke passed: version ${packed.version}, ${packed.tools.length} tools`);

    const sourceParent = join(temporary, 'source');
    mkdirSync(sourceParent, { recursive: true });
    extractTarGz(readFileSync(join(assetDir, sourceName)), sourceParent);
    const sourceDir = join(sourceParent, `${base}-${manifest.version}-source`);
    if (!existsSync(join(sourceDir, 'package.json'))) {
      throw new Error('Source archive did not extract the expected package root');
    }
    run(npm, ['ci', '--no-audit', '--no-fund'], sourceDir, 300000);
    run(npm, ['run', 'build'], sourceDir, 300000);
    const sourced = await smokeInstalledServer({
      command: process.execPath,
      args: [join(sourceDir, 'dist/src/server/main.js')],
      cwd: sourceDir,
      expectedVersion: manifest.version
    });
    console.log(`Source archive smoke passed: version ${sourced.version}, ${sourced.tools.length} tools`);
    return { packed, sourced };
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
}

async function runCli() {
  const [assetDir = 'release-assets'] = process.argv.slice(2);
  await smokePackedRelease({ root: process.cwd(), assetDir });
}

const isMain = process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  runCli().catch(error => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
