import {
  discoverIntelligenceLane,
  ExtractionError,
  normalizeTrendMode,
  normalizeTrendWindow,
  toPublicExtractionResult,
  type IntelligenceLaneDependencies,
  type PublicExtractionResult,
} from '@webstractor/core';
import { createGetXApiFetcher } from './getxapi-transport';
import { createGitHubApiFetcher } from './github-api-transport';
import { createStackExchangeApiFetcher } from './stack-exchange-api-transport';
import { enrichTrendIntelligence } from './trend-intelligence';

type LaneRuntime = Pick<Env, 'EXTRACT_RATE_LIMITER'> & {
  DB?: D1Database;
  GETX_API_KEY?: string;
  GITHUB_ACCESS_TOKEN?: string;
  STACK_EXCHANGE_API_KEY?: string;
};

export interface PublicIntelligenceLane { result: PublicExtractionResult; ttl: number; }

/** One quota reservation covers one bounded, independently cached homepage lane. */
export async function runPublicIntelligenceLane(
  clientKey: string,
  runtime: LaneRuntime,
  options: IntelligenceLaneDependencies,
): Promise<PublicIntelligenceLane> {
  const rate = await runtime.EXTRACT_RATE_LIMITER.limit({ key: clientKey });
  if (!rate.success) throw new ExtractionError('rate_limited', 'Request rate limit exceeded.', 429, 60);
  const fetcher = options.fetcher ?? fetch;
  const mode = options.mode ? normalizeTrendMode(options.mode) : undefined;
  const window = options.window ? normalizeTrendWindow(options.window) : undefined;
  const result = await discoverIntelligenceLane({
    ...options,
    mode,
    window,
    getXApiFetcher: options.getXApiFetcher ?? createGetXApiFetcher(runtime.GETX_API_KEY, fetcher),
    githubApiFetcher: options.githubApiFetcher ?? createGitHubApiFetcher(runtime.GITHUB_ACCESS_TOKEN, fetcher),
    stackExchangeApiFetcher: options.stackExchangeApiFetcher ?? createStackExchangeApiFetcher(runtime.STACK_EXCHANGE_API_KEY, fetcher),
  });
  const enriched = mode && window
    ? await enrichTrendIntelligence(result, runtime.DB, { mode, window, now: options.now })
    : result;
  return {
    result: toPublicExtractionResult(enriched),
    ttl: 3_600,
  };
}
