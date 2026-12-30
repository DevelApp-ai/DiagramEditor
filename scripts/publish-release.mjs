#!/usr/bin/env node

import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

function headers(token, contentType) {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28',
    ...(contentType ? { 'Content-Type': contentType } : {})
  };
}

async function responseError(response, method, path) {
  const body = await response.text();
  return new Error(`${method} ${path} -> HTTP ${response.status}: ${body.slice(0, 500)}`);
}

async function getJson(fetchImpl, apiUrl, token, path) {
  const response = await fetchImpl(`${apiUrl}${path}`, {
    headers: headers(token)
  });
  if (!response.ok) {
    throw await responseError(response, 'GET', path);
  }
  return response.json();
}

function digest(data) {
  return createHash('sha256').update(data).digest('hex');
}

function validateAssets(assets) {
  const names = new Set();
  for (const asset of assets) {
    if (!asset.name || asset.name.includes('/') || asset.name.includes('\\') || names.has(asset.name)) {
      throw new Error(`Release asset names must be unique plain file names: ${asset.name}`);
    }
    if (!(asset.data instanceof Uint8Array) || asset.data.length === 0) {
      throw new Error(`Release asset ${asset.name} must contain non-empty bytes`);
    }
    names.add(asset.name);
  }
}

export async function publishRelease(options) {
  const {
    token,
    repository,
    tag,
    sha,
    notes,
    assets = [],
    fetchImpl = fetch
  } = options;
  const apiUrl = (options.apiUrl ?? 'https://api.github.com').replace(/\/$/, '');
  const uploadUrl = (options.uploadUrl ?? 'https://uploads.github.com').replace(/\/$/, '');

  if (!token || !/^[^/]+\/[^/]+$/.test(repository ?? '')) {
    throw new Error('A token and an owner/repository repository are required');
  }
  if (!/^v\d+\.\d+\.\d+$/.test(tag ?? '')) {
    throw new Error(`Release tag must have the exact form vX.Y.Z; received ${tag}`);
  }
  if (!/^[0-9a-f]{40}$/i.test(sha ?? '')) {
    throw new Error('The release target must be a full commit SHA');
  }
  if (!notes?.trim()) {
    throw new Error('Release notes must not be empty');
  }
  validateAssets(assets);

  const releasePath = `/repos/${repository}/releases/tags/${encodeURIComponent(tag)}`;
  const getExisting = async () => {
    const response = await fetchImpl(`${apiUrl}${releasePath}`, {
      headers: headers(token)
    });
    if (response.status === 404) {
      return null;
    }
    if (!response.ok) {
      throw await responseError(response, 'GET', releasePath);
    }
    return response.json();
  };

  const resolveTagSha = async () => {
    const refPath = `/repos/${repository}/git/ref/tags/${encodeURIComponent(tag)}`;
    const ref = await getJson(fetchImpl, apiUrl, token, refPath);
    let object = ref.object;
    for (let depth = 0; object?.type === 'tag' && depth < 5; depth += 1) {
      const tagObject = await getJson(
        fetchImpl,
        apiUrl,
        token,
        `/repos/${repository}/git/tags/${object.sha}`
      );
      object = tagObject.object;
    }
    if (object?.type !== 'commit' || typeof object.sha !== 'string') {
      throw new Error(`Tag ${tag} does not resolve to a commit`);
    }
    return object.sha;
  };

  const verifyExisting = async release => {
    const actualSha = await resolveTagSha();
    if (actualSha.toLowerCase() !== sha.toLowerCase()) {
      throw new Error(
        `Release ${tag} already exists at ${actualSha}, not the requested ${sha}`
      );
    }
    return release;
  };

  const downloadAsset = async asset => {
    if (typeof asset.id !== 'number') {
      throw new Error(`Release asset ${asset.name} has no numeric asset ID`);
    }
    const path = `/repos/${repository}/releases/assets/${asset.id}`;
    const response = await fetchImpl(`${apiUrl}${path}`, {
      headers: { ...headers(token), Accept: 'application/octet-stream' }
    });
    if (!response.ok) {
      throw await responseError(response, 'GET', path);
    }
    return Buffer.from(await response.arrayBuffer());
  };

  const verifyAssetBytes = async (asset, expected) => {
    const actual = await downloadAsset(asset);
    if (!actual.equals(expected)) {
      throw new Error(
        `Release asset ${asset.name} already exists with different bytes; refusing to overwrite it`
      );
    }
    return digest(expected);
  };

  const ensureAssets = async initialRelease => {
    if (assets.length === 0) {
      return [];
    }
    if (typeof initialRelease.id !== 'number') {
      throw new Error('The GitHub Release has no numeric ID for asset upload');
    }
    let release = initialRelease;
    const results = [];
    for (const asset of [...assets].sort((a, b) =>
      a.name < b.name ? -1 : a.name > b.name ? 1 : 0
    )) {
      const expected = Buffer.from(asset.data);
      const existing = (release.assets ?? []).find(candidate => candidate.name === asset.name);
      if (existing) {
        const sha256 = await verifyAssetBytes(existing, expected);
        results.push({ name: asset.name, action: 'existing', sha256 });
        continue;
      }

      const path = `/repos/${repository}/releases/${release.id}/assets?name=${encodeURIComponent(asset.name)}`;
      const response = await fetchImpl(`${uploadUrl}${path}`, {
        method: 'POST',
        headers: headers(token, asset.contentType ?? 'application/octet-stream'),
        body: expected
      });
      if (response.ok) {
        const uploaded = await response.json();
        let uploadedAsset = uploaded;
        if (typeof uploadedAsset.id !== 'number') {
          release = await getExisting();
          uploadedAsset = (release?.assets ?? []).find(candidate => candidate.name === asset.name);
        }
        const sha256 = await verifyAssetBytes(
          { id: uploadedAsset?.id, name: asset.name },
          expected
        );
        results.push({ name: asset.name, action: 'uploaded', sha256 });
        continue;
      }

      const errorBody = await response.text();
      if (response.status === 422) {
        release = await getExisting();
        const concurrent = (release?.assets ?? []).find(candidate => candidate.name === asset.name);
        if (release && concurrent) {
          await verifyExisting(release);
          const sha256 = await verifyAssetBytes(concurrent, expected);
          results.push({ name: asset.name, action: 'existing', sha256 });
          continue;
        }
      }
      throw new Error(`POST ${path} -> HTTP ${response.status}: ${errorBody.slice(0, 500)}`);
    }
    return results;
  };

  let release = await getExisting();
  let action = 'existing';
  if (release) {
    await verifyExisting(release);
  } else {
    const createPath = `/repos/${repository}/releases`;
    const response = await fetchImpl(`${apiUrl}${createPath}`, {
      method: 'POST',
      headers: headers(token, 'application/json'),
      body: JSON.stringify({
        tag_name: tag,
        target_commitish: sha,
        name: tag,
        body: notes,
        draft: false,
        prerelease: false
      })
    });

    if (response.ok) {
      release = await response.json();
      action = 'created';
    } else {
      const errorBody = await response.text();
      if (response.status === 422) {
        release = await getExisting();
        if (release) {
          await verifyExisting(release);
        }
      }
      if (!release) {
        throw new Error(`POST ${createPath} -> HTTP ${response.status}: ${errorBody.slice(0, 500)}`);
      }
    }
  }

  const assetResults = await ensureAssets(release);
  return {
    action,
    htmlUrl: release.html_url ?? '',
    ...(assets.length > 0 ? { assets: assetResults } : {})
  };
}

function contentType(name) {
  if (name.endsWith('.tgz') || name.endsWith('.tar.gz')) {
    return 'application/gzip';
  }
  if (name.endsWith('.txt') || name === 'SHA256SUMS') {
    return 'text/plain; charset=utf-8';
  }
  return 'application/octet-stream';
}

async function runCli() {
  const [notesPath, assetDir] = process.argv.slice(2);
  if (!notesPath || !assetDir) {
    throw new Error('Usage: node scripts/publish-release.mjs notes.md release-assets');
  }
  const names = readdirSync(assetDir, { withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => entry.name)
    .sort();
  if (!names.includes('SHA256SUMS') || !names.some(name => name.endsWith('.tgz'))) {
    throw new Error('The asset directory must contain an npm tarball and SHA256SUMS');
  }
  const assets = names.map(name => ({
    name,
    data: readFileSync(join(assetDir, name)),
    contentType: contentType(name)
  }));
  const token = process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN;
  const result = await publishRelease({
    token,
    repository: process.env.GITHUB_REPOSITORY,
    tag: process.env.GITHUB_REF_NAME,
    sha: process.env.RELEASE_COMMIT_SHA ?? process.env.GITHUB_SHA,
    notes: readFileSync(notesPath, 'utf8'),
    assets,
    apiUrl: process.env.GITHUB_API_URL,
    uploadUrl: process.env.GITHUB_UPLOAD_URL
  });
  console.log(`Release ${result.action}: ${result.htmlUrl}`);
  for (const asset of result.assets ?? []) {
    console.log(`Asset ${asset.action}: ${asset.name} (${asset.sha256})`);
  }
}

const isMain = process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  runCli().catch(error => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
