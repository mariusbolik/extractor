import {
  ExtractionError,
  searchXUsers,
  toPublicExtractionResult,
  type PublicExtractionResult,
  type XUserSearchDependencies,
} from '@webstractor/core';
import { createGetXApiFetcher } from './getxapi-transport';

type XUserSearchRuntime = Pick<Env, 'EXTRACT_RATE_LIMITER'> & { GETX_API_KEY?: string };

export interface PublicXUserSearch {
  result: PublicExtractionResult;
  ttl: number;
}

export async function runPublicXUserSearch(
  query: string,
  clientKey: string,
  runtime: XUserSearchRuntime,
  options: XUserSearchDependencies = {},
): Promise<PublicXUserSearch> {
  const rate = await runtime.EXTRACT_RATE_LIMITER.limit({ key: clientKey });
  if (!rate.success) throw new ExtractionError('rate_limited', 'Request rate limit exceeded.', 429, 60);
  return {
    result: toPublicExtractionResult(await searchXUsers(query, {
      ...options,
      getXApiFetcher: options.getXApiFetcher
        ?? createGetXApiFetcher(runtime.GETX_API_KEY, options.fetcher ?? fetch),
    })),
    ttl: 3_600,
  };
}
