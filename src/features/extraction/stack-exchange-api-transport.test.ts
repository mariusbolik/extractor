import { describe, expect, it, vi } from 'vitest';
import { createStackExchangeApiFetcher } from './stack-exchange-api-transport';

describe('Stack Exchange API credential transport', () => {
  it('adds the key only as a fixed request parameter', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const request = input instanceof Request ? input : new Request(input);
      expect(new URL(request.url).searchParams.get('key')).toBe('server-key');
      expect(request.headers.has('Authorization')).toBe(false);
      expect(request.headers.has('Cookie')).toBe(false);
      return Response.json({ items: [], quota_remaining: 100 });
    });
    const transport = createStackExchangeApiFetcher(' server-key ', fetcher)!;
    await transport('https://api.stackexchange.com/2.3/questions?site=stackoverflow', {
      headers: { Authorization: 'Bearer caller-secret', Cookie: 'session=secret' },
    });
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it('rejects arbitrary destinations and methods before network access', async () => {
    const fetcher = vi.fn<typeof fetch>();
    const transport = createStackExchangeApiFetcher('server-key', fetcher)!;
    await expect(transport('https://api.stackexchange.com/2.3/users')).rejects.toThrow(TypeError);
    await expect(transport('https://example.com/2.3/questions')).rejects.toThrow(TypeError);
    await expect(transport('https://api.stackexchange.com/2.3/questions', { method: 'POST' })).rejects.toThrow(TypeError);
    expect(fetcher).not.toHaveBeenCalled();
  });
});
