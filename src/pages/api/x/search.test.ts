import { describe, expect, it } from 'vitest';
import { ALL, GET } from './search';

describe('retired X keyword-search route', () => {
  it('returns a non-cacheable 410 compatibility response', async () => {
    const response = await GET({} as never);

    expect(response.status).toBe(410);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      error: {
        code: 'unsupported_operation',
        message: 'X keyword post search is unavailable without account authentication. Use /v1/extract with an exact public X post or profile URL.',
      },
    });
  });

  it('rejects non-GET methods', async () => {
    const response = await ALL({} as never);

    expect(response.status).toBe(405);
    expect(response.headers.get('Allow')).toBe('GET');
  });
});
