import { describe, expect, it, vi } from 'vitest';
import { createXGuestFetcher } from './x-guest-transport';

type SessionRow = {
  guest_token: string;
  expires_at: number;
  blocked_until: number | null;
  updated_at: number;
};

function fakeD1() {
  let row: SessionRow | null = null;
  const prepare = vi.fn((sql: string) => {
    let params: unknown[] = [];
    const statement = {
      bind(...values: unknown[]) {
        params = values;
        return statement;
      },
      async first() {
        if (!sql.startsWith('SELECT')) throw new Error(`Unexpected first(): ${sql}`);
        return row;
      },
      async run() {
        if (sql.startsWith('INSERT')) {
          row = {
            guest_token: String(params[1]),
            expires_at: Number(params[2]),
            blocked_until: null,
            updated_at: Number(params[3]),
          };
        } else if (sql.startsWith('UPDATE')) {
          if (row && row.guest_token === params[3]) {
            row.blocked_until = Number(params[0]);
            row.updated_at = Number(params[1]);
          }
        } else if (sql.startsWith('DELETE')) {
          if (row && row.guest_token === params[1]) row = null;
        } else {
          throw new Error(`Unexpected run(): ${sql}`);
        }
        return { success: true, meta: {}, results: [] };
      },
    };
    return statement;
  });
  return {
    db: { prepare } as unknown as D1Database,
    row: () => row,
    prepare,
  };
}

describe('X guest transport', () => {
  it('stores one anonymous session in D1 and reuses it for fixed GraphQL requests', async () => {
    const store = fakeD1();
    const observedHeaders: Headers[] = [];
    const upstream = vi.fn<typeof fetch>(async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input.toString());
      if (url.pathname === '/1.1/guest/activate.json') {
        return Response.json({ guest_token: 'test-guest-token' });
      }
      observedHeaders.push(new Headers(init?.headers));
      return Response.json({ data: {} }, {
        headers: { 'x-rate-limit-limit': '150', 'x-rate-limit-remaining': '149' },
      });
    });
    const guestFetch = createXGuestFetcher(store.db, upstream);
    const endpoint = 'https://api.x.com/graphql/query-id/UserByScreenName?variables=%7B%7D';

    await expect(guestFetch(endpoint)).resolves.toMatchObject({ status: 200 });
    await expect(guestFetch(endpoint)).resolves.toMatchObject({ status: 200 });

    expect(upstream).toHaveBeenCalledTimes(3);
    expect(store.row()).toMatchObject({ guest_token: 'test-guest-token', blocked_until: null });
    expect(observedHeaders).toHaveLength(2);
    for (const headers of observedHeaders) {
      expect(headers.get('Authorization')).toMatch(/^Bearer /);
      expect(headers.get('x-guest-token')).toBe('test-guest-token');
      expect(headers.get('x-csrf-token')).toMatch(/^[a-f0-9]{32}$/);
      expect(headers.get('Cookie')).toContain('guest_id=v1%3Atest-guest-token');
    }
  });

  it('shares an upstream reset through D1 state instead of rotating tokens after a 429', async () => {
    const store = fakeD1();
    const reset = Math.floor(Date.now() / 1000) + 120;
    const upstream = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(input instanceof Request ? input.url : input.toString());
      if (url.pathname === '/1.1/guest/activate.json') {
        return Response.json({ guest_token: 'limited-guest-token' });
      }
      return Response.json({ errors: [{ message: 'Rate limit exceeded' }] }, {
        status: 429,
        headers: { 'x-rate-limit-reset': String(reset) },
      });
    });
    const guestFetch = createXGuestFetcher(store.db, upstream);
    const endpoint = 'https://api.x.com/graphql/query-id/UserTweets?variables=%7B%7D';

    const first = await guestFetch(endpoint);
    const second = await guestFetch(endpoint);

    expect(first.status).toBe(429);
    expect(second.status).toBe(429);
    expect(Number(second.headers.get('Retry-After'))).toBeGreaterThan(0);
    expect(store.row()).toMatchObject({
      guest_token: 'limited-guest-token',
      blocked_until: reset,
    });
    expect(upstream).toHaveBeenCalledTimes(2);
  });

  it('rejects arbitrary destinations before creating a guest session', async () => {
    const store = fakeD1();
    const upstream = vi.fn<typeof fetch>();
    const guestFetch = createXGuestFetcher(store.db, upstream);

    await expect(guestFetch('https://example.com/graphql/query')).rejects.toThrow(
      'only accepts fixed api.x.com GraphQL requests',
    );
    expect(upstream).not.toHaveBeenCalled();
  });
});
