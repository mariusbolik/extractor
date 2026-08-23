import { ExtractionError } from '../errors';
import type { ExtractionDependencies, ExtractionResult } from '../types';
import { fetchFxTwitter, fxTwitterPostItem } from './fxtwitter';
import { fetchGetXApi, getXApiData, getXApiPostItem } from './getxapi';

export { extractXProfile } from './x-profile';

function tweetIdFromUrl(url: URL): string {
  const match = url.pathname.match(/^\/[^/]+\/status\/(\d+)/i);
  if (!match) throw new ExtractionError('invalid_url', 'Enter a public X status URL.', 400);
  return match[1];
}

/** Extract one exact public X/Twitter post through bounded hosted data representations. */
export async function extractTweet(
  url: URL,
  dependencies: ExtractionDependencies = {},
): Promise<ExtractionResult> {
  const id = tweetIdFromUrl(url);
  const fallbackHandle = url.pathname.match(/^\/([^/]+)\/status\//i)?.[1] ?? '';
  let fxError: unknown;
  try {
    const payload = await fetchFxTwitter(`/2/status/${encodeURIComponent(id)}`, dependencies.fetcher);
    const post = fxTwitterPostItem(payload.status, fallbackHandle);
    if (post) return { ...post, method: 'fxtwitter-api' };
    fxError = new ExtractionError('not_found', 'The X post is unavailable, private, or deleted.', 404);
  } catch (error) {
    fxError = error;
  }

  if (!dependencies.getXApiFetcher) throw fxError;
  const payload = await fetchGetXApi(`/twitter/tweet/detail?id=${encodeURIComponent(id)}`, dependencies.getXApiFetcher);
  const post = getXApiPostItem(getXApiData(payload), fallbackHandle);
  if (!post) throw new ExtractionError('not_found', 'The X post is unavailable, private, or deleted.', 404);

  return { ...post, method: 'getxapi' };
}
