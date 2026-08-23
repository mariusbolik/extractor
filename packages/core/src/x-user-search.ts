import { fxTwitterProfileItem, fetchFxTwitter } from './adapters/fxtwitter';
import { fetchGetXApi, getXApiData, getXApiProfileItem } from './adapters/getxapi';
import { ExtractionError } from './errors';
import { stableSearchId } from './identity';
import { escapeMarkdown } from './markdown';
import { normalizeSearchQuery } from './search';
import type { ExtractedItem, ExtractionResult, XUserSearchDependencies } from './types';

const MAX_RESULTS = 20;

function normalizedLimit(value: number | undefined): number {
  const limit = value ?? 10;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_RESULTS) {
    throw new ExtractionError('invalid_request', `Limit must be an integer from 1 to ${MAX_RESULTS}.`, 400);
  }
  return limit;
}

function resultUrl(value: string | undefined, query: string): string {
  if (value) {
    try {
      const url = new URL(value);
      if ((url.protocol === 'http:' || url.protocol === 'https:') && !url.username && !url.password) return url.toString();
    } catch {
      // The stable public URL below remains the feed's representation.
    }
  }
  return `https://api.webstractor.com/v1/x/users?q=${encodeURIComponent(query)}`;
}

function exactHandle(query: string): string | null {
  const handle = query.replace(/^@/, '');
  return /^[A-Za-z0-9_]{1,15}$/.test(handle) ? handle : null;
}

function markdown(query: string, items: ExtractedItem[]): string {
  return [
    `# X profile for ${escapeMarkdown(query)}`,
    ...items.map((item, index) => [
      `${index + 1}. [${escapeMarkdown(item.title ?? 'X profile')}](${item.url})`,
      item.attributes.biography ? `   ${escapeMarkdown(item.attributes.biography)}` : '',
    ].filter(Boolean).join('\n\n')),
  ].join('\n\n');
}

/** Resolve one exact public X handle through bounded hosted data representations. */
export async function searchXUsers(
  rawQuery: string,
  dependencies: XUserSearchDependencies = {},
): Promise<ExtractionResult> {
  const query = normalizeSearchQuery(rawQuery);
  const limit = normalizedLimit(dependencies.limit);
  const handle = exactHandle(query);
  if (!handle) {
    throw new ExtractionError('invalid_request', 'Enter one exact X handle, with or without @.', 400);
  }

  let profile: ExtractedItem | null = null;
  let fxError: unknown;
  try {
    const payload = await fetchFxTwitter(`/2/profile/${encodeURIComponent(handle)}`, dependencies.fetcher);
    profile = fxTwitterProfileItem(payload.user, handle);
    if (!profile) fxError = new ExtractionError('not_found', 'No public X profile was found.', 404);
  } catch (error) {
    fxError = error;
  }
  if (!profile && dependencies.getXApiFetcher) {
    const payload = await fetchGetXApi(
      `/twitter/user/info?userName=${encodeURIComponent(handle)}`,
      dependencies.getXApiFetcher,
    );
    profile = getXApiProfileItem(getXApiData(payload), handle);
  } else if (!profile && fxError) {
    throw fxError;
  }
  const items = profile ? [profile] : [];
  const id = await stableSearchId('x-user-search', {
    query: query.toLocaleLowerCase('en-US'),
    limit,
  });
  return {
    type: 'feed',
    source: 'x',
    id,
    url: resultUrl(dependencies.resultUrl, query),
    title: `X profile for @${handle}`,
    author: null,
    publishedAt: null,
    content: markdown(query, items),
    media: [],
    attributes: { feedType: 'x-user-search', query, resultCount: items.length },
    items,
    method: 'x-user-search-json',
  };
}
