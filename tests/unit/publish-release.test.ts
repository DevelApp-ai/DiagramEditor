import { describe, expect, it } from 'vitest';
import { publishRelease } from '../../scripts/publish-release.mjs';

const sha = 'a'.repeat(40);
const otherSha = 'b'.repeat(40);
const options = {
  token: 'test-token',
  repository: 'DevelApp-ai/DiagramEditor',
  tag: 'v0.2.0',
  sha,
  notes: '### Added\n- Release entry\n'
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  });
}

type RecordedRequest = {
  url: string;
  method: string;
  body?: string;
};

describe('idempotent release publication', () => {
  it('creates one release with the exact tag, commit, and notes', async () => {
    const requests: RecordedRequest[] = [];
    const fetchMock: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      requests.push({
        url,
        method,
        body: typeof init?.body === 'string' ? init.body : undefined
      });
      if (url.includes('/releases/tags/')) {
        return json({ message: 'Not Found' }, 404);
      }
      if (url.endsWith('/releases') && method === 'POST') {
        return json({ html_url: 'https://example.test/release' }, 201);
      }
      throw new Error(`Unexpected request ${method} ${url}`);
    };

    const result = await publishRelease({ ...options, fetchImpl: fetchMock });
    expect(result.action).toBe('created');
    const create = requests.find(request => request.method === 'POST');
    expect(create).toBeDefined();
    const payload = JSON.parse(create?.body ?? '{}');
    expect(payload).toMatchObject({
      tag_name: 'v0.2.0',
      target_commitish: sha,
      name: 'v0.2.0',
      body: options.notes,
      draft: false,
      prerelease: false
    });
  });

  it('treats an existing release at the same tag commit as success', async () => {
    let posts = 0;
    const fetchMock: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.includes('/releases/tags/')) {
        return json({ html_url: 'https://example.test/existing' });
      }
      if (url.includes('/git/ref/tags/')) {
        return json({ object: { type: 'commit', sha } });
      }
      if (init?.method === 'POST') {
        posts += 1;
      }
      throw new Error(`Unexpected request ${url}`);
    };

    const result = await publishRelease({ ...options, fetchImpl: fetchMock });
    expect(result).toEqual({
      action: 'existing',
      htmlUrl: 'https://example.test/existing'
    });
    expect(posts).toBe(0);
  });

  it('resolves an annotated tag and absorbs a concurrent create conflict', async () => {
    let releaseGets = 0;
    const fetchMock: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.includes('/releases/tags/')) {
        releaseGets += 1;
        return releaseGets === 1
          ? json({ message: 'Not Found' }, 404)
          : json({ html_url: 'https://example.test/concurrent' });
      }
      if (url.endsWith('/releases') && init?.method === 'POST') {
        return json({ message: 'Already exists' }, 422);
      }
      if (url.includes('/git/ref/tags/')) {
        return json({ object: { type: 'tag', sha: 'tag-object' } });
      }
      if (url.includes('/git/tags/tag-object')) {
        return json({ object: { type: 'commit', sha } });
      }
      throw new Error(`Unexpected request ${url}`);
    };

    const result = await publishRelease({ ...options, fetchImpl: fetchMock });
    expect(result.action).toBe('existing');
    expect(result.htmlUrl).toBe('https://example.test/concurrent');
  });

  it('refuses to reuse a release whose tag points at another commit', async () => {
    const fetchMock: typeof fetch = async input => {
      const url = String(input);
      if (url.includes('/releases/tags/')) {
        return json({ html_url: 'https://example.test/wrong' });
      }
      if (url.includes('/git/ref/tags/')) {
        return json({ object: { type: 'commit', sha: otherSha } });
      }
      throw new Error(`Unexpected request ${url}`);
    };

    await expect(
      publishRelease({ ...options, fetchImpl: fetchMock })
    ).rejects.toThrow(/already exists at/);
  });
});
