#!/usr/bin/env node

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  CODEQL_CHECK,
  capDescription,
  classifyChecks
} from './ci-gate.mjs';

function sleep(milliseconds) {
  return new Promise(resolveSleep => setTimeout(resolveSleep, milliseconds));
}

async function apiJson(apiUrl, token, path, options = {}) {
  const method = options.method ?? 'GET';
  const response = await fetch(`${apiUrl}${path}`, {
    method,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      ...(options.body ? { 'Content-Type': 'application/json' } : {})
    },
    ...(options.body ? { body: JSON.stringify(options.body) } : {})
  });
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`${method} ${path} -> HTTP ${response.status}: ${body.slice(0, 500)}`);
  }
  const text = await response.text();
  return text ? JSON.parse(text) : null;
}

async function listCheckRuns(apiUrl, token, repository, sha) {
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

async function listOpenPullRequests(apiUrl, token, repository) {
  const pullRequests = [];
  for (let page = 1; page <= 10; page += 1) {
    const data = await apiJson(
      apiUrl,
      token,
      `/repos/${repository}/pulls?state=open&per_page=100&page=${page}`
    );
    pullRequests.push(...data);
    if (data.length < 100) {
      return pullRequests;
    }
  }
  throw new Error('Pull-request pagination exceeded 1,000 open PRs');
}

async function postStatus(apiUrl, token, repository, target, state, description) {
  await apiJson(
    apiUrl,
    token,
    `/repos/${repository}/statuses/${target.sha}`,
    {
      method: 'POST',
      body: {
        state,
        context: 'all_ok',
        description: capDescription(description),
        target_url: target.url
      }
    }
  );
}

async function evaluateTarget(apiUrl, token, repository, target, wait) {
  const waitMinutes = Number(process.env.RECONCILE_WAIT_MINUTES ?? '10');
  const pollSeconds = Number(process.env.RECONCILE_POLL_SECONDS ?? '30');
  const deadline = Date.now() + waitMinutes * 60_000;
  let firstEvaluation = true;

  for (;;) {
    const checkRuns = await listCheckRuns(apiUrl, token, repository, target.sha);
    const result = classifyChecks(checkRuns, {
      includeUnknown: true,
      requiredSolo: [CODEQL_CHECK]
    });
    const finalEvaluation = !wait ||
      result.state !== 'pending' ||
      Date.now() >= deadline;

    if (firstEvaluation || finalEvaluation) {
      const statusState = result.state === 'failure'
        ? 'failure'
        : result.state === 'success'
          ? 'success'
          : 'pending';
      await postStatus(
        apiUrl,
        token,
        repository,
        target,
        statusState,
        result.description
      );
      console.log(
        `PR #${target.number} (${target.sha}): all_ok = ${statusState} (${result.description})`
      );
      firstEvaluation = false;
    }

    if (finalEvaluation) {
      return result;
    }
    await sleep(Math.min(pollSeconds * 1000, Math.max(0, deadline - Date.now())));
  }
}

async function runCli() {
  const token = process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN;
  const repository = process.env.GITHUB_REPOSITORY;
  const eventPath = process.env.GITHUB_EVENT_PATH;
  if (!token || !repository || !eventPath) {
    throw new Error('GH_TOKEN, GITHUB_REPOSITORY, and GITHUB_EVENT_PATH are required');
  }

  const apiUrl = (process.env.GITHUB_API_URL ?? 'https://api.github.com').replace(/\/$/, '');
  const event = JSON.parse(readFileSync(eventPath, 'utf8'));
  const eventName = process.env.GITHUB_EVENT_NAME;
  let targets;

  if (eventName === 'pull_request') {
    targets = [{
      number: event.pull_request.number ?? event.number,
      sha: event.pull_request.head.sha,
      url: event.pull_request.html_url
    }];
  } else {
    const pullRequests = await listOpenPullRequests(apiUrl, token, repository);
    targets = pullRequests.map(pullRequest => ({
      number: pullRequest.number,
      sha: pullRequest.head.sha,
      url: pullRequest.html_url
    }));
  }

  let failed = false;
  for (const target of targets) {
    try {
      await evaluateTarget(
        apiUrl,
        token,
        repository,
        target,
        eventName === 'pull_request'
      );
    } catch (error) {
      failed = true;
      const message = error instanceof Error ? error.message : String(error);
      console.error(`PR #${target.number}: all_ok reconciler error: ${message}`);
      try {
        await postStatus(
          apiUrl,
          token,
          repository,
          target,
          'error',
          `all_ok reconciler error: ${message}`
        );
      } catch (statusError) {
        console.error(`Could not post error status for PR #${target.number}: ${statusError}`);
      }
    }
  }

  if (failed) {
    process.exitCode = 1;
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
