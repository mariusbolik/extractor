import {
  ExtractionError,
  searchFlights,
  toPublicExtractionResult,
  type FlightSearchDependencies,
  type PublicExtractionResult,
} from '@webstractor/core';

type SearchRuntime = Pick<Env, 'EXTRACT_RATE_LIMITER'>;

export interface PublicFlightSearch {
  result: PublicExtractionResult;
  ttl: number;
}

/** Run one anonymous public flight lookup through the standard shared quota. */
export async function runPublicFlightSearch(
  origin: string,
  destination: string,
  departure: string,
  clientKey: string,
  runtime: SearchRuntime,
  options: FlightSearchDependencies = {},
): Promise<PublicFlightSearch> {
  const rate = await runtime.EXTRACT_RATE_LIMITER.limit({ key: clientKey });
  if (!rate.success) throw new ExtractionError('rate_limited', 'Request rate limit exceeded.', 429, 60);
  return { result: toPublicExtractionResult(await searchFlights(origin, destination, departure, options)), ttl: 3_600 };
}

export async function runPublicFlightAutocomplete(
  query: string,
  clientKey: string,
  runtime: SearchRuntime,
  options: FlightSearchDependencies = {},
): Promise<PublicFlightSearch> {
  const rate = await runtime.EXTRACT_RATE_LIMITER.limit({ key: clientKey });
  if (!rate.success) throw new ExtractionError('rate_limited', 'Request rate limit exceeded.', 429, 60);
  const { autocompleteFlightLocations } = await import('@webstractor/core');
  return { result: toPublicExtractionResult(await autocompleteFlightLocations(query, options)), ttl: 3_600 };
}
