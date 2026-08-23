import {
  ExtractionError,
  searchHotels,
  toPublicExtractionResult,
  type HotelSearchDependencies,
  type PublicExtractionResult,
} from '@webstractor/core';

type SearchRuntime = Pick<Env, 'EXTRACT_RATE_LIMITER'>;

export interface PublicHotelSearch {
  result: PublicExtractionResult;
  ttl: number;
}

/** Run one anonymous public hotel lookup through the standard shared quota. */
export async function runPublicHotelSearch(
  query: string,
  checkIn: string,
  checkOut: string,
  clientKey: string,
  runtime: SearchRuntime,
  options: HotelSearchDependencies = {},
): Promise<PublicHotelSearch> {
  const rate = await runtime.EXTRACT_RATE_LIMITER.limit({ key: clientKey });
  if (!rate.success) throw new ExtractionError('rate_limited', 'Request rate limit exceeded.', 429, 60);
  return { result: toPublicExtractionResult(await searchHotels(query, checkIn, checkOut, options)), ttl: 3_600 };
}
