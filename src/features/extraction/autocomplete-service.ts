import {
  autocompleteSearch,
  ExtractionError,
  toPublicExtractionResult,
  type AutocompleteDependencies,
  type PublicExtractionResult,
} from '@webstractor/core';

type AutocompleteRuntime = Pick<Env, 'EXTRACT_RATE_LIMITER'>;

export interface PublicAutocomplete {
  result: PublicExtractionResult;
  ttl: number;
}

/** Run one uncached autocomplete request through the shared standard quota. */
export async function runPublicAutocomplete(
  query: string,
  clientKey: string,
  runtime: AutocompleteRuntime,
  options: AutocompleteDependencies = {},
): Promise<PublicAutocomplete> {
  const rate = await runtime.EXTRACT_RATE_LIMITER.limit({ key: clientKey });
  if (!rate.success) {
    throw new ExtractionError('rate_limited', 'Request rate limit exceeded.', 429, 60);
  }

  return {
    result: toPublicExtractionResult(await autocompleteSearch(query, options)),
    ttl: 3_600,
  };
}
