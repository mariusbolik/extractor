import {
  ExtractionError,
  searchXPosts,
  toPublicExtractionResult,
  type PublicExtractionResult,
  type XSearchDependencies,
} from '@webstractor/core';

type XSearchRuntime = Pick<Env, 'EXTRACT_RATE_LIMITER'>;

export interface PublicXSearch {
  result: PublicExtractionResult;
  ttl: number;
}

/** Execute one uncached, browser-free public X post search through the standard quota. */
export async function runPublicXSearch(
  query: string,
  clientKey: string,
  runtime: XSearchRuntime,
  options: XSearchDependencies = {},
): Promise<PublicXSearch> {
  const rate = await runtime.EXTRACT_RATE_LIMITER.limit({ key: clientKey });
  if (!rate.success) {
    throw new ExtractionError('rate_limited', 'Request rate limit exceeded.', 429, 60);
  }
  return { result: toPublicExtractionResult(await searchXPosts(query, options)), ttl: 3_600 };
}
