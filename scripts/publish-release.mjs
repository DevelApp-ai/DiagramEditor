#!/usr/bin/env node

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

function headers(token, includeJson = false) {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'X-GitHub-Api-Version': '2022-11-28',
    ...(includeJson ? { 'Content-Type': 'application/json' } : {})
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

export async function publishRelease(options) {
  const {
    token,
    repository,
    tag,
    sha,
    notes,
    fetchImpl = fetch
  } = options;
  const apiUrl = (options.apiUrl ?? 'https://api.github.com').replace(/\/$/, '');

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
    return {
      action: 'existing',
      htmlUrl: release.html_url ?? ''
    };
  };

  const existing = await getExisting();
  if (existing) {
    return verifyExisting(existing);
  }

  const createPath = `/repos/${repository}/releases`;
  const response = await fetchImpl(`${apiUrl}${createPath}`, {
    method: 'POST',
    headers: headers(token, true),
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
    const release = await response.json();
    return {
      action: 'created',
      htmlUrl: release.html_url ?? ''
    };
  }

  const errorBody = await response.text();
  if (response.status === 422) {
    const concurrent = await getExisting();
    if (concurrent) {
      return verifyExisting(concurrent);
    }
  }
  throw new Error(`POST ${createPath} -> HTTP ${response.status}: ${errorBody.slice(0, 500)}`);
}

async function runCli() {
  const [notesPath] = process.argv.slice(2);
  if (!notesPath) {
    throw new Error('Usage: node scripts/publish-release.mjs notes.md');
  }
  const token = process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN;
  const result = await publishRelease({
    token,
    repository: process.env.GITHUB_REPOSITORY,
    tag: process.env.GITHUB_REF_NAME,
    sha: process.env.RELEASE_COMMIT_SHA ?? process.env.GITHUB_SHA,
    notes: readFileSync(notesPath, 'utf8'),
    apiUrl: process.env.GITHUB_API_URL
  });
  console.log(`Release ${result.action}: ${result.htmlUrl}`);
}

const isMain = process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  runCli().catch(error => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
