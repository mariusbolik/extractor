import { ExtractionError } from '../errors';
import { escapeMarkdown } from '../markdown';
import type { ExtractedItem, ExtractionDependencies, ExtractionResult } from '../types';
import { xProfileHandle } from '../url';
import { fetchFxTwitter, fxTwitterPostItem, fxTwitterProfileItem, fxTwitterResults } from './fxtwitter';
import {
  fetchGetXApi,
  getXApiData,
  getXApiPostItem,
  getXApiProfileItem,
  getXApiTweets,
} from './getxapi';

function newestPostsFirst(left: ExtractedItem, right: ExtractedItem): number {
  const leftTimestamp = left.publishedAt ? Date.parse(left.publishedAt) : Number.NaN;
  const rightTimestamp = right.publishedAt ? Date.parse(right.publishedAt) : Number.NaN;
  if (Number.isFinite(leftTimestamp) && Number.isFinite(rightTimestamp) && leftTimestamp !== rightTimestamp) {
    return rightTimestamp - leftTimestamp;
  }
  if (Number.isFinite(leftTimestamp) !== Number.isFinite(rightTimestamp)) {
    return Number.isFinite(rightTimestamp) ? 1 : -1;
  }
  return (right.id ?? '').localeCompare(left.id ?? '');
}

/** Resolve one exact public X profile and its bounded recent post feed. */
export async function extractXProfile(
  url: URL,
  dependencies: ExtractionDependencies = {},
): Promise<ExtractionResult> {
  const requestedHandle = xProfileHandle(url);
  if (!requestedHandle) throw new ExtractionError('invalid_url', 'Enter a public X profile URL.', 400);

  let profile: ExtractedItem | null = null;
  let usedFallback = false;
  let profileError: unknown;
  try {
    const profilePayload = await fetchFxTwitter(`/2/profile/${encodeURIComponent(requestedHandle)}`, dependencies.fetcher);
    profile = fxTwitterProfileItem(profilePayload.user, requestedHandle);
    if (!profile) profileError = new ExtractionError('not_found', 'No public X profile was found.', 404);
  } catch (error) {
    profileError = error;
  }
  if (!profile) {
    if (!dependencies.getXApiFetcher) throw profileError;
    const endpoint = `/twitter/user/info?userName=${encodeURIComponent(requestedHandle)}`;
    const profilePayload = await fetchGetXApi(endpoint, dependencies.getXApiFetcher);
    profile = getXApiProfileItem(getXApiData(profilePayload), requestedHandle);
    usedFallback = true;
  }
  if (!profile) throw new ExtractionError('not_found', 'No public X profile was found.', 404);

  const handle = String(profile.attributes.handle ?? `@${requestedHandle}`).replace(/^@/, '');
  let items: ExtractedItem[] = [];
  let timelineError: unknown;
  try {
    const timelineEndpoint = new URL(`/2/profile/${encodeURIComponent(handle)}/statuses`, 'https://api.fxtwitter.com');
    timelineEndpoint.searchParams.set('count', '20');
    const timelinePayload = await fetchFxTwitter(`${timelineEndpoint.pathname}${timelineEndpoint.search}`, dependencies.fetcher);
    items = fxTwitterResults(timelinePayload)
      .map((status) => fxTwitterPostItem(status, handle))
      .filter((item): item is ExtractedItem => item !== null);
  } catch (error) {
    timelineError = error;
  }
  if (!items.length && dependencies.getXApiFetcher) {
    const timelineEndpoint = new URL('/twitter/user/tweets', 'https://api.getxapi.com');
    if (profile.id) timelineEndpoint.searchParams.set('userId', profile.id);
    else timelineEndpoint.searchParams.set('userName', handle);
    const timelinePayload = await fetchGetXApi(`${timelineEndpoint.pathname}${timelineEndpoint.search}`, dependencies.getXApiFetcher);
    items = getXApiTweets(timelinePayload)
      .map((post) => getXApiPostItem(post, handle))
      .filter((item): item is ExtractedItem => item !== null);
    usedFallback = true;
  } else if (!items.length && timelineError) {
    throw timelineError;
  }
  items = items.sort(newestPostsFirst).slice(0, 20);

  const content = [
    `# ${escapeMarkdown(profile.title ?? `@${handle}`)}`,
    profile.content ? escapeMarkdown(profile.content) : '',
    ...items.map((item) => [
      `## [${escapeMarkdown(item.title ?? 'Post')}](${item.url})`,
      item.publishedAt ? `Published ${item.publishedAt}` : '',
      item.content,
    ].filter(Boolean).join('\n\n')),
  ].filter(Boolean).join('\n\n---\n\n');

  return {
    ...profile,
    type: 'profile',
    publishedAt: items[0]?.publishedAt ?? null,
    content,
    items,
    method: usedFallback ? 'getxapi' : 'fxtwitter-api',
  };
}
