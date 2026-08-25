import { ExtractionError } from './errors';
import { discoverGitHubTrends, normalizeGitHubTrendTimeframe } from './github-trends';
import { discoverModels, normalizeModelSort } from './models';
import { discoverSecurityAdvisories, normalizeAdvisorySeverity, normalizeSecurityTimeframe } from './security-advisories';
import { discoverSocialTrendLane, SOCIAL_TREND_LANE_SOURCES } from './social';
import type { ExtractionResult, IntelligenceLaneDependencies, IntelligenceLaneSource, ModelCatalogType } from './types';

export const INTELLIGENCE_LANE_SOURCES = [
  ...SOCIAL_TREND_LANE_SOURCES,
  'github',
  'model',
  'dataset',
  'space',
  'security-advisories',
] as const;

const DEFAULT_LIMIT = 5;
const MAX_LIMIT = 5;

function normalizeLimit(value: number | undefined): number {
  if (value === undefined) return DEFAULT_LIMIT;
  if (!Number.isInteger(value) || value < 1 || value > MAX_LIMIT) {
    throw new ExtractionError('invalid_request', 'Limit must be an integer from 1 to 5.', 400);
  }
  return value;
}

export function normalizeIntelligenceLaneSource(value: string | undefined): IntelligenceLaneSource {
  const normalized = value?.trim().toLowerCase();
  if (!normalized || !(INTELLIGENCE_LANE_SOURCES as readonly string[]).includes(normalized)) {
    throw new ExtractionError('invalid_request', `Source must be one of: ${INTELLIGENCE_LANE_SOURCES.join(', ')}.`, 400);
  }
  return normalized as IntelligenceLaneSource;
}

/** Fetch one independent homepage lane without reloading unrelated platforms. */
export async function discoverIntelligenceLane(
  dependencies: IntelligenceLaneDependencies,
): Promise<ExtractionResult> {
  const source = normalizeIntelligenceLaneSource(dependencies.source);
  const limit = normalizeLimit(dependencies.limit);
  const resultUrl = dependencies.resultUrl ?? 'https://webstractor.com/#now';

  if ((SOCIAL_TREND_LANE_SOURCES as readonly string[]).includes(source)) {
    return discoverSocialTrendLane({
      ...dependencies,
      source: source as typeof SOCIAL_TREND_LANE_SOURCES[number],
      limit,
      resultUrl,
    });
  }
  if (source === 'github') {
    return discoverGitHubTrends({
      fetcher: dependencies.fetcher,
      githubApiFetcher: dependencies.githubApiFetcher,
      timeframe: dependencies.mode ? dependencies.window === '7d' ? '7d' : '1d' : normalizeGitHubTrendTimeframe(dependencies.timeframe),
      limit,
      now: dependencies.now,
      resultUrl,
    });
  }
  if (source === 'security-advisories') {
    return discoverSecurityAdvisories({
      fetcher: dependencies.fetcher,
      githubApiFetcher: dependencies.githubApiFetcher,
      severity: normalizeAdvisorySeverity(dependencies.severity),
      timeframe: normalizeSecurityTimeframe(dependencies.timeframe),
      limit,
      now: dependencies.now,
      resultUrl,
    });
  }
  return discoverModels({
    fetcher: dependencies.fetcher,
    type: source as ModelCatalogType,
    sort: normalizeModelSort(dependencies.sort),
    limit,
    resultUrl,
  });
}
