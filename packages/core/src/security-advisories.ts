import { ExtractionError } from './errors';
import { fetchPublicPage } from './fetch';
import { stableSearchId } from './identity';
import { escapeMarkdown } from './markdown';
import type {
  AdvisoryEcosystem,
  AdvisorySeverity,
  AffectedPackage,
  ExtractedItem,
  ExtractionResult,
  SecurityAdvisoryDependencies,
  SecurityTimeframe,
} from './types';

export const ADVISORY_ECOSYSTEMS = ['any', 'actions', 'composer', 'erlang', 'go', 'maven', 'npm', 'nuget', 'other', 'pip', 'pub', 'rubygems', 'rust', 'swift'] as const;
export const ADVISORY_SEVERITIES = ['any', 'unknown', 'low', 'medium', 'high', 'critical'] as const;
export const SECURITY_TIMEFRAMES = ['any', '1d', '7d', '30d'] as const;

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;
const GITHUB_API_ORIGIN = 'https://api.github.com';

type JsonObject = Record<string, unknown>;

function object(value: unknown): JsonObject | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as JsonObject : null;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function isoDate(value: unknown): string | null {
  const raw = text(value);
  const timestamp = Date.parse(raw);
  return raw && Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
}

function safeGitHubUrl(value: unknown): string | null {
  const raw = text(value);
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && url.hostname === 'github.com' ? url.toString() : null;
  } catch {
    return null;
  }
}

function normalizeLimit(value: number | undefined): number {
  if (value === undefined) return DEFAULT_LIMIT;
  if (!Number.isInteger(value) || value < 1 || value > MAX_LIMIT) {
    throw new ExtractionError('invalid_request', `Limit must be an integer from 1 to ${MAX_LIMIT}.`, 400);
  }
  return value;
}

function normalizeChoice<T extends string>(value: string | undefined, values: readonly T[], fallback: T, label: string): T {
  const candidate = value?.trim().toLowerCase() || fallback;
  if (!(values as readonly string[]).includes(candidate)) {
    throw new ExtractionError('invalid_request', `${label} must be one of: ${values.join(', ')}.`, 400);
  }
  return candidate as T;
}

export function normalizeAdvisoryEcosystem(value: string | undefined): AdvisoryEcosystem {
  return normalizeChoice(value, ADVISORY_ECOSYSTEMS, 'any', 'Ecosystem');
}

export function normalizeAdvisorySeverity(value: string | undefined): AdvisorySeverity {
  const normalized = value?.trim().toLowerCase() === 'moderate' ? 'medium' : value;
  return normalizeChoice(normalized, ADVISORY_SEVERITIES, 'any', 'Severity');
}

export function normalizeSecurityTimeframe(value: string | undefined): SecurityTimeframe {
  return normalizeChoice(value, SECURITY_TIMEFRAMES, '7d', 'Timeframe');
}

export function normalizeAdvisoryIdentifier(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const identifier = value.trim().toUpperCase();
  if (!/^CVE-\d{4}-\d{4,}$/.test(identifier) && !/^GHSA-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(identifier)) {
    throw new ExtractionError('invalid_request', 'Identifier must be a complete CVE or GHSA identifier.', 400);
  }
  return identifier;
}

function affectedPackages(value: unknown): AffectedPackage[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate) => {
    const vulnerability = object(candidate);
    const packageData = object(vulnerability?.package);
    const ecosystem = text(packageData?.ecosystem);
    const name = text(packageData?.name);
    const vulnerableVersionRange = text(vulnerability?.vulnerable_version_range);
    const firstPatched = vulnerability?.first_patched_version;
    const firstPatchedVersion = text(firstPatched) || text(object(firstPatched)?.identifier);
    if (!ecosystem || !name || !vulnerableVersionRange) return [];
    return [{ ecosystem, name, vulnerableVersionRange, ...(firstPatchedVersion ? { firstPatchedVersion } : {}) }];
  }).slice(0, 100);
}

function cvss(value: JsonObject): { score?: number; vector?: string } {
  const severities = object(value.cvss_severities);
  const v4 = object(severities?.cvss_v4);
  const v3 = object(severities?.cvss_v3);
  const legacy = object(value.cvss);
  for (const data of [v4, v3, legacy]) {
    const score = data?.score;
    const vector = text(data?.vector_string);
    if (typeof score === 'number' && Number.isFinite(score) && score >= 0 && score <= 10 && (score > 0 || vector)) {
      return { score, ...(vector ? { vector } : {}) };
    }
  }
  return {};
}

function advisoryItem(value: unknown): ExtractedItem | null {
  const advisory = object(value);
  const advisoryId = text(advisory?.ghsa_id).toUpperCase();
  const cveId = text(advisory?.cve_id).toUpperCase();
  const summary = text(advisory?.summary);
  const url = safeGitHubUrl(advisory?.html_url);
  if (!advisoryId || !summary || !url || isoDate(advisory?.withdrawn_at)) return null;
  const rawSeverity = text(advisory?.severity).toLowerCase();
  const severity = (rawSeverity === 'moderate' ? 'medium' : rawSeverity) as Exclude<AdvisorySeverity, 'any'>;
  if (!ADVISORY_SEVERITIES.includes(severity)) return null;
  const packages = affectedPackages(advisory?.vulnerabilities);
  const cweIds = Array.isArray(advisory?.cwes)
    ? advisory.cwes.map((entry) => text(object(entry)?.cwe_id)).filter(Boolean).slice(0, 50)
    : [];
  const metrics = cvss(advisory ?? {});
  const description = text(advisory?.description);
  const boundedDescription = description.length > 12_000
    ? `${description.slice(0, 12_000).replace(/\s+\S*$/, '').trim()}…`
    : description;
  const packageSummary = packages.map((item) => `${item.ecosystem}:${item.name} ${item.vulnerableVersionRange}`).join('\n');

  return {
    type: 'document',
    source: 'github',
    id: advisoryId,
    url,
    title: summary,
    author: 'GitHub Advisory Database',
    publishedAt: isoDate(advisory?.published_at),
    content: [
      `# ${escapeMarkdown(summary)}`,
      `${advisoryId}${cveId ? ` · ${cveId}` : ''} · ${severity.toUpperCase()}`,
      boundedDescription,
      packageSummary ? `Affected packages:\n\n${escapeMarkdown(packageSummary)}` : '',
      `[Open advisory](${url})`,
    ].filter(Boolean).join('\n\n'),
    media: [],
    attributes: {
      advisoryId,
      ...(cveId ? { cveId } : {}),
      severity,
      description: summary,
      ...(isoDate(advisory?.updated_at) ? { modifiedAt: isoDate(advisory?.updated_at)! } : {}),
      ...(metrics.score !== undefined ? { cvssScore: metrics.score } : {}),
      ...(metrics.vector ? { cvssVector: metrics.vector } : {}),
      ...(cweIds.length ? { cweIds } : {}),
      ...(packages.length ? { affectedPackages: packages } : {}),
    },
  };
}

function cutoff(timeframe: SecurityTimeframe, now: Date): string | null {
  if (timeframe === 'any') return null;
  const days = timeframe === '1d' ? 1 : timeframe === '30d' ? 30 : 7;
  return new Date(now.getTime() - days * 86_400_000).toISOString().slice(0, 10);
}

function publicResultUrl(value: string | undefined, options: {
  identifier?: string;
  ecosystem: AdvisoryEcosystem;
  severity: AdvisorySeverity;
  timeframe: SecurityTimeframe;
  limit: number;
}): string {
  if (value) {
    try {
      const url = new URL(value);
      if (url.protocol === 'https:' || url.protocol === 'http:') return url.toString();
    } catch {
      // Use the canonical URL below.
    }
  }
  const url = new URL('/v1/security/advisories', 'https://api.webstractor.com');
  if (options.identifier) url.searchParams.set('identifier', options.identifier);
  url.searchParams.set('ecosystem', options.ecosystem);
  url.searchParams.set('severity', options.severity);
  url.searchParams.set('timeframe', options.timeframe);
  url.searchParams.set('limit', String(options.limit));
  return url.toString();
}

/** Discover reviewed public security advisories with fixed, documented filters. */
export async function discoverSecurityAdvisories(
  dependencies: SecurityAdvisoryDependencies = {},
): Promise<ExtractionResult> {
  const identifier = normalizeAdvisoryIdentifier(dependencies.identifier);
  const ecosystem = normalizeAdvisoryEcosystem(dependencies.ecosystem);
  const severity = normalizeAdvisorySeverity(dependencies.severity);
  const timeframe = normalizeSecurityTimeframe(dependencies.timeframe);
  const limit = normalizeLimit(dependencies.limit);
  const endpoint = new URL('/advisories', GITHUB_API_ORIGIN);
  endpoint.searchParams.set('per_page', String(limit));
  endpoint.searchParams.set('sort', 'published');
  endpoint.searchParams.set('direction', 'desc');
  endpoint.searchParams.set('type', 'reviewed');
  endpoint.searchParams.set('is_withdrawn', 'false');
  if (identifier?.startsWith('CVE-')) endpoint.searchParams.set('cve_id', identifier);
  if (identifier?.startsWith('GHSA-')) endpoint.searchParams.set('ghsa_id', identifier);
  if (ecosystem !== 'any') endpoint.searchParams.set('ecosystem', ecosystem);
  if (severity !== 'any') endpoint.searchParams.set('severity', severity);
  const publishedAfter = cutoff(timeframe, dependencies.now ?? new Date());
  if (publishedAfter) endpoint.searchParams.set('published', `>=${publishedAfter}`);

  const page = await fetchPublicPage(endpoint, dependencies.githubApiFetcher ?? dependencies.fetcher ?? fetch, 'application/vnd.github+json');
  let payload: unknown;
  try {
    payload = JSON.parse(page.body);
  } catch {
    throw new ExtractionError('upstream_error', 'GitHub returned invalid security advisory data.', 502);
  }
  if (!Array.isArray(payload)) throw new ExtractionError('upstream_error', 'GitHub returned invalid security advisory data.', 502);
  const items = payload.map(advisoryItem).filter((item): item is ExtractedItem => item !== null).slice(0, limit);
  if (!items.length) throw new ExtractionError('not_found', 'No matching public security advisories were found.', 404);
  const title = identifier ? `Security advisory ${identifier}` : 'Recent security advisories';
  const id = await stableSearchId('security-advisories', { identifier, ecosystem, severity, timeframe, limit });

  return {
    type: 'feed',
    source: 'security-advisories',
    id,
    url: publicResultUrl(dependencies.resultUrl, { identifier, ecosystem, severity, timeframe, limit }),
    title,
    author: null,
    publishedAt: new Date().toISOString(),
    content: [
      `# ${escapeMarkdown(title)}`,
      ...items.map((item) => `- [${escapeMarkdown(item.title || item.id || 'Security advisory')}](${item.url})`),
    ].join('\n\n'),
    media: [],
    attributes: {
      feedType: 'security-advisories',
      ...(identifier ? { identifier } : {}),
      ecosystem,
      severity,
      timeframe,
      resultCount: items.length,
    },
    items,
    method: 'github-advisories-json',
  };
}
