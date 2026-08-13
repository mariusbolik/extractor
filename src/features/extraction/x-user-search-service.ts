import {
  ExtractionError,
  searchXUsers,
  toPublicExtractionResult,
  type PublicExtractionResult,
  type XUserSearchDependencies,
} from '@webstractor/core';
import { createXGuestFetcher } from './x-guest-transport';

type XUserSearchRuntime = Pick<Env, 'DB' | 'EXTRACT_RATE_LIMITER'>;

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
      xGuestFetcher: options.xGuestFetcher
        ?? createXGuestFetcher(runtime.DB, options.fetcher ?? fetch),
    })),
    ttl: 3_600,
  };
}
