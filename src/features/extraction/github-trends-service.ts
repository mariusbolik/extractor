import {
  discoverGitHubTrends,
  ExtractionError,
  toPublicExtractionResult,
  type GitHubTrendsDependencies,
  type PublicExtractionResult,
} from '@webstractor/core';
import { createGitHubApiFetcher } from './github-api-transport';

type GitHubRuntime = Pick<Env, 'EXTRACT_RATE_LIMITER'> & { GITHUB_ACCESS_TOKEN?: string };

export interface PublicGitHubTrendsFeed {
  result: PublicExtractionResult;
  ttl: number;
}

/** Execute one uncached GitHub repository-trend lookup through the standard quota. */
export async function runPublicGitHubTrends(
  clientKey: string,
  runtime: GitHubRuntime,
  options: GitHubTrendsDependencies = {},
): Promise<PublicGitHubTrendsFeed> {
  const rate = await runtime.EXTRACT_RATE_LIMITER.limit({ key: clientKey });
  if (!rate.success) {
    throw new ExtractionError('rate_limited', 'Request rate limit exceeded.', 429, 60);
  }
  return {
    result: toPublicExtractionResult(await discoverGitHubTrends({
      ...options,
      githubApiFetcher: options.githubApiFetcher
        ?? createGitHubApiFetcher(runtime.GITHUB_ACCESS_TOKEN, options.fetcher ?? fetch),
    })),
    ttl: 3_600,
  };
}
