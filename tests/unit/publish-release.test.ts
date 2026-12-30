import { createHash } from 'node:crypto';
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
      publishRelease({
        ...options,
        assets: [{ name: 'artifact.tgz', data: Buffer.from('artifact') }],
        fetchImpl: fetchMock
      })
    ).rejects.toThrow(/already exists at/);
  });
});

describe('idempotent release asset publication', () => {
  const name = 'diagrameditor-0.2.0.tgz';
  const data = Buffer.from('deterministic artifact bytes');
  const assets = [{ name, data, contentType: 'application/gzip' }];
  const uploadUrl = 'https://uploads.example.test';

  function binary(body: Buffer): Response {
    return new Response(new Uint8Array(body), {
      status: 200,
      headers: { 'Content-Type': 'application/octet-stream' }
    });
  }

  it('uploads a new asset and verifies the remote bytes', async () => {
    const requests: Array<{ url: string; method: string; body?: unknown }> = [];
    const fetchMock: typeof fetch = async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      requests.push({ url, method, body: init?.body });
      if (url.includes('/releases/tags/')) {
        return json({ message: 'Not Found' }, 404);
      }
      if (url.endsWith('/releases') && method === 'POST') {
        return json({ id: 7, html_url: 'https://example.test/new', assets: [] }, 201);
      }
      if (url.startsWith(uploadUrl) && method === 'POST') {
        return json({ id: 11, name }, 201);
      }
      if (url.includes('/releases/assets/11')) {
        return binary(data);
      }
      throw new Error(`Unexpected request ${method} ${url}`);
    };

    const result = await publishRelease({
      ...options,
      assets,
      uploadUrl,
      fetchImpl: fetchMock
    });
    expect(result.action).toBe('created');
    expect(result.assets).toEqual([{
      name,
      action: 'uploaded',
      sha256: createHash('sha256').update(data).digest('hex')
    }]);
    const upload = requests.find(request => request.url.startsWith(uploadUrl));
    expect(upload?.method).toBe('POST');
    expect(Buffer.from(upload?.body as Uint8Array).equals(data)).toBe(true);
  });

  it('accepts an existing asset only when its bytes match', async () => {
    let posts = 0;
    const fetchMock: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.includes('/releases/tags/')) {
        return json({
          id: 7,
          html_url: 'https://example.test/existing',
          assets: [{ id: 11, name }]
        });
      }
      if (url.includes('/git/ref/tags/')) {
        return json({ object: { type: 'commit', sha } });
      }
      if (url.includes('/releases/assets/11')) {
        return binary(data);
      }
      if (init?.method === 'POST') {
        posts += 1;
      }
      throw new Error(`Unexpected request ${url}`);
    };

    const result = await publishRelease({ ...options, assets, uploadUrl, fetchImpl: fetchMock });
    expect(result.assets?.[0]?.action).toBe('existing');
    expect(posts).toBe(0);
  });

  it('refuses to overwrite an existing asset with different bytes', async () => {
    const fetchMock: typeof fetch = async input => {
      const url = String(input);
      if (url.includes('/releases/tags/')) {
        return json({ id: 7, assets: [{ id: 11, name }] });
      }
      if (url.includes('/git/ref/tags/')) {
        return json({ object: { type: 'commit', sha } });
      }
      if (url.includes('/releases/assets/11')) {
        return binary(Buffer.from('different bytes'));
      }
      throw new Error(`Unexpected request ${url}`);
    };

    await expect(
      publishRelease({ ...options, assets, uploadUrl, fetchImpl: fetchMock })
    ).rejects.toThrow(/different bytes/);
  });

  it('re-verifies a concurrent asset upload conflict instead of duplicating it', async () => {
    let releaseGets = 0;
    const fetchMock: typeof fetch = async (input, init) => {
      const url = String(input);
      if (url.includes('/releases/tags/')) {
        releaseGets += 1;
        return json({
          id: 7,
          html_url: 'https://example.test/concurrent-asset',
          assets: releaseGets === 1 ? [] : [{ id: 11, name }]
        });
      }
      if (url.includes('/git/ref/tags/')) {
        return json({ object: { type: 'commit', sha } });
      }
      if (url.startsWith(uploadUrl) && init?.method === 'POST') {
        return json({ message: 'Already exists' }, 422);
      }
      if (url.includes('/releases/assets/11')) {
        return binary(data);
      }
      throw new Error(`Unexpected request ${url}`);
    };

    const result = await publishRelease({ ...options, assets, uploadUrl, fetchImpl: fetchMock });
    expect(result.assets?.[0]?.action).toBe('existing');
    expect(releaseGets).toBe(2);
  });
});
