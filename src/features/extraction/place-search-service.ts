import {
  ExtractionError,
  searchPlaces,
  toPublicExtractionResult,
  type PlaceSearchDependencies,
  type PublicExtractionResult,
} from '@webstractor/core';

type SearchRuntime = Pick<Env, 'EXTRACT_RATE_LIMITER'>;

export interface PublicPlaceSearch {
  result: PublicExtractionResult;
  ttl: number;
}

/** Run one submitted place lookup through the shared standard quota. */
export async function runPublicPlaceSearch(
  query: string,
  clientKey: string,
  runtime: SearchRuntime,
  options: PlaceSearchDependencies = {},
): Promise<PublicPlaceSearch> {
  const rate = await runtime.EXTRACT_RATE_LIMITER.limit({ key: clientKey });
  if (!rate.success) {
    throw new ExtractionError('rate_limited', 'Request rate limit exceeded.', 429, 60);
  }

  const extracted = await searchPlaces(query, options);
  const typedFilter = options.type !== undefined && options.type !== 'any';
  const degradedCatalog = extracted.method === 'place-search-photon'
    && !typedFilter
    && (extracted.items?.length ?? 0) > 0;
  return {
    result: toPublicExtractionResult(extracted),
    ttl: degradedCatalog ? 120 : 3_600,
  };
}
