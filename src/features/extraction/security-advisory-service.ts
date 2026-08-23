import {
  discoverSecurityAdvisories,
  ExtractionError,
  toPublicExtractionResult,
  type PublicExtractionResult,
  type SecurityAdvisoryDependencies,
} from '@webstractor/core';
import { createGitHubApiFetcher } from './github-api-transport';

type SecurityRuntime = Pick<Env, 'EXTRACT_RATE_LIMITER'> & { GITHUB_ACCESS_TOKEN?: string };

export interface PublicSecurityAdvisories {
  result: PublicExtractionResult;
  ttl: number;
}

/** Execute one uncached reviewed-advisory lookup through the standard quota. */
export async function runPublicSecurityAdvisories(
  clientKey: string,
  runtime: SecurityRuntime,
  options: SecurityAdvisoryDependencies = {},
): Promise<PublicSecurityAdvisories> {
  const rate = await runtime.EXTRACT_RATE_LIMITER.limit({ key: clientKey });
  if (!rate.success) throw new ExtractionError('rate_limited', 'Request rate limit exceeded.', 429, 60);
  return {
    result: toPublicExtractionResult(await discoverSecurityAdvisories({
      ...options,
      githubApiFetcher: options.githubApiFetcher
        ?? createGitHubApiFetcher(runtime.GITHUB_ACCESS_TOKEN, options.fetcher ?? fetch),
    })),
    ttl: 3_600,
  };
}
