import { describe, expect, it, vi } from 'vitest';
import { ExtractionResponseSchema } from '@webstractor/core';
import { runPublicSecurityAdvisories } from './security-advisory-service';

describe('runPublicSecurityAdvisories', () => {
  it('keeps the GitHub credential in the host transport and returns a one-hour feed', async () => {
    const limiter = vi.fn(async () => ({ success: true }));
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const request = input instanceof Request ? input : new Request(input);
      expect(request.headers.get('Authorization')).toBe('Bearer server-secret');
      return Response.json([{
        ghsa_id: 'GHSA-1234-5678-9ABC', cve_id: 'CVE-2026-12345',
        html_url: 'https://github.com/advisories/GHSA-1234-5678-9ABC',
        summary: 'Example advisory', description: 'Public details.', severity: 'high',
        published_at: '2026-08-20T10:00:00Z', updated_at: '2026-08-21T10:00:00Z', withdrawn_at: null,
        vulnerabilities: [], cwes: [],
      }]);
    });
    const result = await runPublicSecurityAdvisories('client-1', {
      EXTRACT_RATE_LIMITER: { limit: limiter } as unknown as RateLimit,
      GITHUB_ACCESS_TOKEN: 'server-secret',
    }, { fetcher, timeframe: 'any', limit: 1 });
    expect(limiter).toHaveBeenCalledOnce();
    expect(result.ttl).toBe(3_600);
    expect(ExtractionResponseSchema.parse(result.result)).toEqual(result.result);
    expect(result.result).toMatchObject({ schemaVersion: 1, type: 'feed', source: 'security-advisories' });
  });
});
