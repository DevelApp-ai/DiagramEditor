#!/usr/bin/env node

import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const CODEQL_CHECK = 'Analyze (javascript-typescript)';

export const RACE_PAIRS = Object.freeze([
  Object.freeze({
    name: 'validate',
    local: 'validate-z13a-linux',
    hosted: 'validate-hosted'
  }),
  Object.freeze({
    name: 'audit',
    local: 'audit-z13a-linux',
    hosted: 'audit-hosted'
  }),
  Object.freeze({
    name: 'secret-scan',
    local: 'secret-scan-z13a-linux',
    hosted: 'secret-scan-hosted'
  })
]);

const IGNORED_EXACT = new Set([
  'all_ok',
  'hosted-fallback-armed',
  'release-z13a-linux',
  'release-hosted'
]);

function compareRuns(left, right) {
  const leftId = Number(left.id ?? 0);
  const rightId = Number(right.id ?? 0);
  if (leftId !== rightId) {
    return leftId - rightId;
  }

  const leftTime = Date.parse(left.started_at ?? '') || 0;
  const rightTime = Date.parse(right.started_at ?? '') || 0;
  return leftTime - rightTime;
}

function latestByName(checkRuns) {
  const latest = new Map();
  for (const run of Array.isArray(checkRuns) ? checkRuns : []) {
    if (!run || typeof run.name !== 'string') {
      continue;
    }
    const previous = latest.get(run.name);
    if (!previous || compareRuns(run, previous) > 0) {
      latest.set(run.name, run);
    }
  }
  return latest;
}

function succeeded(run) {
  return run?.status === 'completed' && run?.conclusion === 'success';
}

function terminalNonSuccess(run) {
  return run?.status === 'completed' && run?.conclusion !== 'success';
}

function describeRun(run) {
  if (!run) {
    return 'missing';
  }
  if (run.status !== 'completed') {
    return run.status ?? 'unknown';
  }
  return run.conclusion ?? 'no conclusion';
}

export function capDescription(value, maximum = 140) {
  const text = String(value);
  if (text.length <= maximum) {
    return text;
  }
  return `${text.slice(0, maximum - 3)}...`;
}

/**
 * Classify required race pairs and solo checks. A pair is green when either
 * lane succeeded, failed only when both lanes are terminal non-success, and
 * pending otherwise. The newest check run with a given name wins.
 */
export function classifyChecks(checkRuns, options = {}) {
  const pairs = options.pairs ?? RACE_PAIRS;
  const requiredSolo = options.requiredSolo ?? [CODEQL_CHECK];
  const includeUnknown = options.includeUnknown ?? false;
  const latest = latestByName(checkRuns);
  const consumed = new Set();
  const failed = [];
  const pending = [];
  const green = [];

  for (const pair of pairs) {
    consumed.add(pair.local);
    consumed.add(pair.hosted);
    const local = latest.get(pair.local);
    const hosted = latest.get(pair.hosted);

    if (succeeded(local) || succeeded(hosted)) {
      green.push(pair.name);
      continue;
    }

    if (local && hosted && terminalNonSuccess(local) && terminalNonSuccess(hosted)) {
      failed.push(
        `${pair.name} (local ${describeRun(local)}, hosted ${describeRun(hosted)})`
      );
      continue;
    }

    pending.push(
      `${pair.name} (local ${describeRun(local)}, hosted ${describeRun(hosted)})`
    );
  }

  for (const name of requiredSolo) {
    consumed.add(name);
    const run = latest.get(name);
    if (succeeded(run)) {
      green.push(name);
    } else if (terminalNonSuccess(run)) {
      failed.push(`${name} (${describeRun(run)})`);
    } else {
      pending.push(`${name} (${describeRun(run)})`);
    }
  }

  if (includeUnknown) {
    for (const [name, run] of latest) {
      if (
        consumed.has(name) ||
        IGNORED_EXACT.has(name) ||
        name.startsWith('reconcile')
      ) {
        continue;
      }
      if (succeeded(run)) {
        green.push(name);
      } else if (terminalNonSuccess(run)) {
        failed.push(`${name} (${describeRun(run)})`);
      } else {
        pending.push(`${name} (${describeRun(run)})`);
      }
    }
  }

  const state = failed.length > 0
    ? 'failure'
    : pending.length > 0
      ? 'pending'
      : 'success';
  const description = state === 'failure'
    ? `failed: ${failed.join(', ')}`
    : state === 'pending'
      ? `waiting: ${pending.join(', ')}`
      : `all required checks green: ${green.join(', ')}`;

  return {
    state,
    description: capDescription(description),
    failed,
    pending,
    green
  };
}

function sleep(milliseconds) {
  return new Promise(resolveSleep => setTimeout(resolveSleep, milliseconds));
}

async function apiJson(apiUrl, token, path) {
  const response = await fetch(`${apiUrl}${path}`, {
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28'
    }
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`GET ${path} -> HTTP ${response.status}: ${body.slice(0, 500)}`);
  }
  return response.json();
}

async function listRunJobs(apiUrl, token, repository, runId) {
  const jobs = [];
  for (let page = 1; page <= 10; page += 1) {
    const data = await apiJson(
      apiUrl,
      token,
      `/repos/${repository}/actions/runs/${runId}/jobs?per_page=100&page=${page}`
    );
    jobs.push(...data.jobs);
    if (data.jobs.length < 100) {
      return jobs;
    }
  }
  throw new Error('Run job pagination exceeded 1,000 jobs');
}

async function listCommitCheckRuns(apiUrl, token, repository, sha) {
  const checkRuns = [];
  for (let page = 1; page <= 10; page += 1) {
    const data = await apiJson(
      apiUrl,
      token,
      `/repos/${repository}/commits/${sha}/check-runs?per_page=100&page=${page}`
    );
    checkRuns.push(...data.check_runs);
    if (data.check_runs.length < 100) {
      return checkRuns;
    }
  }
  throw new Error('Check-run pagination exceeded 1,000 checks');
}

async function runCli() {
  const token = process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN;
  const repository = process.env.GITHUB_REPOSITORY;
  const runId = process.env.GITHUB_RUN_ID;
  const sha = process.env.RELEASE_COMMIT_SHA ?? process.env.GITHUB_SHA;
  if (!token || !repository || !runId || !sha) {
    throw new Error(
      'GH_TOKEN, GITHUB_REPOSITORY, GITHUB_RUN_ID, and RELEASE_COMMIT_SHA or GITHUB_SHA are required'
    );
  }

  const apiUrl = (process.env.GITHUB_API_URL ?? 'https://api.github.com').replace(/\/$/, '');
  const timeoutMinutes = Number(process.env.GATE_TIMEOUT_MINUTES ?? '45');
  const pollSeconds = Number(process.env.GATE_POLL_SECONDS ?? '30');
  const deadline = Date.now() + timeoutMinutes * 60_000;

  for (;;) {
    const [jobs, commitChecks] = await Promise.all([
      listRunJobs(apiUrl, token, repository, runId),
      listCommitCheckRuns(apiUrl, token, repository, sha)
    ]);
    const codeqlChecks = commitChecks.filter(run => run.name === CODEQL_CHECK);
    const result = classifyChecks([...jobs, ...codeqlChecks], {
      includeUnknown: false,
      requiredSolo: [CODEQL_CHECK]
    });
    console.log(`release gate: ${result.state} - ${result.description}`);

    if (result.state === 'success') {
      return;
    }
    if (result.state === 'failure') {
      throw new Error(result.description);
    }
    if (Date.now() >= deadline) {
      throw new Error(`release gate timed out: ${result.description}`);
    }

    await sleep(Math.min(pollSeconds * 1000, Math.max(0, deadline - Date.now())));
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
