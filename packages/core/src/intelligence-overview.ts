import { ExtractionError } from './errors';
import { stableSearchId } from './identity';
import { discoverModels } from './models';
import { discoverSecurityAdvisories } from './security-advisories';
import { normalizeTrendMode, normalizeTrendWindow, normalizeXSignalSort, socialTrends } from './social';
import type { ExtractionResult, IntelligenceOverviewDependencies } from './types';

const DEFAULT_LIMIT = 5;
const MAX_LIMIT = 5;

function normalizeLimit(value: number | undefined): number {
  if (value === undefined) return DEFAULT_LIMIT;
  if (!Number.isInteger(value) || value < 1 || value > MAX_LIMIT) {
    throw new ExtractionError('invalid_request', 'Limit must be an integer from 1 to 5.', 400);
  }
  return value;
}

/**
 * Assemble independent public discovery lanes without inventing a combined
 * ranking. A failure in one lane leaves the remaining live lanes available.
 */
export async function discoverIntelligenceOverview(
  dependencies: IntelligenceOverviewDependencies = {},
): Promise<ExtractionResult> {
  const limit = normalizeLimit(dependencies.limit);
  const xSort = normalizeXSignalSort(dependencies.xSort);
  const mode = normalizeTrendMode(dependencies.mode);
  const window = normalizeTrendWindow(dependencies.window);
  const resultUrl = dependencies.resultUrl ?? `https://api.webstractor.com/v1/intelligence/overview?limit=${limit}&mode=${mode}&window=${window}`;
  const requests = [
    socialTrends({
      fetcher: dependencies.fetcher,
      getXApiFetcher: dependencies.getXApiFetcher,
      githubApiFetcher: dependencies.githubApiFetcher,
      stackExchangeApiFetcher: dependencies.stackExchangeApiFetcher,
      limit,
      xSort,
      mode,
      window,
      now: dependencies.now,
    }),
    discoverModels({ fetcher: dependencies.fetcher, type: 'model', sort: 'trending', limit }),
    discoverModels({ fetcher: dependencies.fetcher, type: 'dataset', sort: 'trending', limit }),
    discoverModels({ fetcher: dependencies.fetcher, type: 'space', sort: 'trending', limit }),
    discoverSecurityAdvisories({
      fetcher: dependencies.fetcher,
      githubApiFetcher: dependencies.githubApiFetcher,
      timeframe: '7d',
      limit,
      now: dependencies.now,
    }),
  ];
  const settled = await Promise.allSettled(requests);
  const items = settled
    .filter((result): result is PromiseFulfilledResult<ExtractionResult> => result.status === 'fulfilled')
    .map((result) => {
      const { method: _method, ...feed } = result.value;
      return feed;
    });
  if (!items.length) throw new ExtractionError('upstream_error', 'Current public intelligence is temporarily unavailable.', 502);
  const title = 'What’s happening, in public.';
  return {
    type: 'feed',
    source: 'intelligence-overview',
    id: await stableSearchId('intelligence-overview', { limit, xSort, mode, window }),
    url: resultUrl,
    title,
    author: null,
    publishedAt: new Date().toISOString(),
    content: [
      `# ${title}`,
      ...items.map((feed) => `## ${feed.title ?? 'Public signals'}\n\n${feed.items?.map((item) => `- [${item.title ?? 'Untitled'}](${item.url})`).join('\n') ?? ''}`),
    ].join('\n\n'),
    media: [],
    attributes: { feedType: 'intelligence-overview', trendMode: mode, trendWindow: window, resultCount: items.length },
    items,
    method: 'intelligence-overview',
  };
}
