import {
  ExtractionError,
  searchSocial,
  socialTrends,
  toPublicExtractionResult,
  type PublicExtractionResult,
  type SocialSearchDependencies,
  type SocialTrendsDependencies,
} from '@webstractor/core';
import { createGetXApiFetcher } from './getxapi-transport';
import { createGitHubApiFetcher } from './github-api-transport';
import { createStackExchangeApiFetcher } from './stack-exchange-api-transport';

type SocialRuntime = Pick<Env, 'EXTRACT_RATE_LIMITER'> & {
  GETX_API_KEY?: string;
  GITHUB_ACCESS_TOKEN?: string;
  STACK_EXCHANGE_API_KEY?: string;
};

export interface PublicSocialFeed {
  result: PublicExtractionResult;
  ttl: number;
}

async function reserveRequest(clientKey: string, runtime: SocialRuntime): Promise<void> {
  const rate = await runtime.EXTRACT_RATE_LIMITER.limit({ key: clientKey });
  if (!rate.success) {
    throw new ExtractionError('rate_limited', 'Request rate limit exceeded.', 429, 60);
  }
}

/** Execute one uncached social topic search through the standard request quota. */
export async function runPublicSocialSearch(
  query: string,
  clientKey: string,
  runtime: SocialRuntime,
  options: SocialSearchDependencies = {},
): Promise<PublicSocialFeed> {
  await reserveRequest(clientKey, runtime);
  return {
    result: toPublicExtractionResult(await searchSocial(query, {
      ...options,
      getXApiFetcher: options.getXApiFetcher
        ?? createGetXApiFetcher(runtime.GETX_API_KEY, options.fetcher ?? fetch),
      stackExchangeApiFetcher: options.stackExchangeApiFetcher
        ?? createStackExchangeApiFetcher(runtime.STACK_EXCHANGE_API_KEY, options.fetcher ?? fetch),
    })),
    ttl: 3_600,
  };
}

/** Execute one uncached public signal board refresh through the standard quota. */
export async function runPublicSocialTrends(
  clientKey: string,
  runtime: SocialRuntime,
  options: SocialTrendsDependencies = {},
): Promise<PublicSocialFeed> {
  await reserveRequest(clientKey, runtime);
  return {
    result: toPublicExtractionResult(await socialTrends({
      ...options,
      getXApiFetcher: options.getXApiFetcher
        ?? createGetXApiFetcher(runtime.GETX_API_KEY, options.fetcher ?? fetch),
      githubApiFetcher: options.githubApiFetcher
        ?? createGitHubApiFetcher(runtime.GITHUB_ACCESS_TOKEN, options.fetcher ?? fetch),
      stackExchangeApiFetcher: options.stackExchangeApiFetcher
        ?? createStackExchangeApiFetcher(runtime.STACK_EXCHANGE_API_KEY, options.fetcher ?? fetch),
    })),
    ttl: 3_600,
  };
}
