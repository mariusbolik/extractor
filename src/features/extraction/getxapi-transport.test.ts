import { describe, expect, it, vi } from 'vitest';
import { createGetXApiFetcher } from './getxapi-transport';

describe('GetXAPI credential transport', () => {
  it('adds the server credential only to fixed read-only API requests', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const request = input instanceof Request ? input : new Request(input);
      expect(request.url).toBe('https://api.getxapi.com/twitter/user/info?userName=cloudflare');
      expect(request.method).toBe('GET');
      expect(request.redirect).toBe('error');
      expect(request.headers.get('Authorization')).toBe('Bearer server-secret');
      expect(request.headers.has('Cookie')).toBe(false);
      return Response.json({ status: 'success' });
    });
    const transport = createGetXApiFetcher(' server-secret ', fetcher)!;

    await transport('https://api.getxapi.com/twitter/user/info?userName=cloudflare', {
      headers: { Cookie: 'caller-session=secret', Authorization: 'Bearer caller-value' },
    });
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it('rejects other hosts and non-GET requests before network access', async () => {
    const fetcher = vi.fn<typeof fetch>();
    const transport = createGetXApiFetcher('server-secret', fetcher)!;

    await expect(transport('https://example.com/twitter/user/info')).rejects.toThrow(TypeError);
    await expect(transport('https://api.getxapi.com/twitter/tweet/create', { method: 'POST' })).rejects.toThrow(TypeError);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('stays disabled when no credential is configured', () => {
    expect(createGetXApiFetcher('')).toBeUndefined();
  });
});
