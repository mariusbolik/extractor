import { describe, expect, it, vi } from 'vitest';
import { ExtractionResponseSchema } from './schema';
import { discoverSecurityAdvisories } from './security-advisories';
import { toPublicExtractionResult } from './types';

const advisory = {
  ghsa_id: 'GHSA-1234-5678-9ABC',
  cve_id: 'CVE-2026-12345',
  html_url: 'https://github.com/advisories/GHSA-1234-5678-9ABC',
  summary: 'Example package allows unsafe input',
  description: 'A detailed public advisory.',
  severity: 'high',
  published_at: '2026-08-20T10:00:00Z',
  updated_at: '2026-08-21T10:00:00Z',
  withdrawn_at: null,
  vulnerabilities: [{
    package: { ecosystem: 'npm', name: 'example-package' },
    vulnerable_version_range: '< 2.0.0',
    first_patched_version: { identifier: '2.0.0' },
  }],
  cvss_severities: {
    cvss_v3: { vector_string: 'CVSS:3.1/AV:N/AC:L', score: 8.8 },
    cvss_v4: { vector_string: 'CVSS:4.0/AV:N/AC:L', score: 9.1 },
  },
  cwes: [{ cwe_id: 'CWE-79', name: 'Cross-site Scripting' }],
};

describe('security advisory discovery', () => {
  it('returns reviewed advisories with affected packages and current CVSS data', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => Response.json([advisory]));
    const result = toPublicExtractionResult(await discoverSecurityAdvisories({
      githubApiFetcher: fetcher,
      ecosystem: 'npm',
      severity: 'high',
      timeframe: '7d',
      limit: 1,
      now: new Date('2026-08-23T12:00:00Z'),
    }));
    expect(ExtractionResponseSchema.parse(result)).toEqual(result);
    expect(result).toMatchObject({
      schemaVersion: 1, type: 'feed', source: 'security-advisories',
      attributes: { ecosystem: 'npm', severity: 'high', timeframe: '7d', resultCount: 1 },
      items: [{
        type: 'document', source: 'github', id: 'GHSA-1234-5678-9ABC',
        attributes: {
          cveId: 'CVE-2026-12345', severity: 'high', cvssScore: 9.1, cweIds: ['CWE-79'],
          affectedPackages: [{ ecosystem: 'npm', name: 'example-package', vulnerableVersionRange: '< 2.0.0', firstPatchedVersion: '2.0.0' }],
        },
      }],
    });
    expect(result).not.toHaveProperty('method');
    const url = new URL(String(fetcher.mock.calls[0]?.[0]));
    expect(url.pathname).toBe('/advisories');
    expect(url.searchParams.get('type')).toBe('reviewed');
    expect(url.searchParams.get('is_withdrawn')).toBe('false');
    expect(url.searchParams.get('published')).toBe('>=2026-08-16');
  });

  it('maps an exact identifier to the documented fixed filter', async () => {
    const fetcher = vi.fn<typeof fetch>(async () => Response.json([advisory]));
    await discoverSecurityAdvisories({
      githubApiFetcher: fetcher,
      identifier: 'cve-2026-12345',
      timeframe: 'any',
      limit: 1,
    });
    const url = new URL(String(fetcher.mock.calls[0]?.[0]));
    expect(url.searchParams.get('cve_id')).toBe('CVE-2026-12345');
    expect(url.searchParams.has('published')).toBe(false);
  });
});
