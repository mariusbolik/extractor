import {
  discoverModels,
  ExtractionError,
  toPublicExtractionResult,
  type ModelSearchDependencies,
  type PublicExtractionResult,
} from '@webstractor/core';

type ModelRuntime = Pick<Env, 'EXTRACT_RATE_LIMITER'>;

export interface PublicModelSearch {
  result: PublicExtractionResult;
  ttl: number;
}

/** Execute one uncached public model-catalog request through the standard quota. */
export async function runPublicModelSearch(
  clientKey: string,
  runtime: ModelRuntime,
  options: ModelSearchDependencies = {},
): Promise<PublicModelSearch> {
  const rate = await runtime.EXTRACT_RATE_LIMITER.limit({ key: clientKey });
  if (!rate.success) throw new ExtractionError('rate_limited', 'Request rate limit exceeded.', 429, 60);
  return {
    result: toPublicExtractionResult(await discoverModels(options)),
    ttl: 3_600,
  };
}
