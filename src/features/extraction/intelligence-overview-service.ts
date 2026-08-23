import {
  discoverIntelligenceOverview,
  ExtractionError,
  toPublicExtractionResult,
  type IntelligenceOverviewDependencies,
  type PublicExtractionResult,
} from '@webstractor/core';
import { createGetXApiFetcher } from './getxapi-transport';
import { createGitHubApiFetcher } from './github-api-transport';
import { createStackExchangeApiFetcher } from './stack-exchange-api-transport';

type OverviewRuntime = Pick<Env, 'EXTRACT_RATE_LIMITER'> & {
  GETX_API_KEY?: string;
  GITHUB_ACCESS_TOKEN?: string;
  STACK_EXCHANGE_API_KEY?: string;
};

export interface PublicIntelligenceOverview { result: PublicExtractionResult; ttl: number; }

/** One quota reservation covers all bounded lanes in the overview refresh. */
export async function runPublicIntelligenceOverview(
  clientKey: string,
  runtime: OverviewRuntime,
  options: IntelligenceOverviewDependencies = {},
): Promise<PublicIntelligenceOverview> {
  const rate = await runtime.EXTRACT_RATE_LIMITER.limit({ key: clientKey });
  if (!rate.success) throw new ExtractionError('rate_limited', 'Request rate limit exceeded.', 429, 60);
  const fetcher = options.fetcher ?? fetch;
  return {
    result: toPublicExtractionResult(await discoverIntelligenceOverview({
      ...options,
      getXApiFetcher: options.getXApiFetcher ?? createGetXApiFetcher(runtime.GETX_API_KEY, fetcher),
      githubApiFetcher: options.githubApiFetcher ?? createGitHubApiFetcher(runtime.GITHUB_ACCESS_TOKEN, fetcher),
      stackExchangeApiFetcher: options.stackExchangeApiFetcher ?? createStackExchangeApiFetcher(runtime.STACK_EXCHANGE_API_KEY, fetcher),
    })),
    ttl: 3_600,
  };
}
