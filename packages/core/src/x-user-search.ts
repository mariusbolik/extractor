import { ExtractionError } from './errors';
import { fetchPublicPage } from './fetch';
import { stableSearchId } from './identity';
import { escapeMarkdown } from './markdown';
import { normalizeSearchQuery } from './search';
import type { ExtractedItem, ExtractionResult, XUserSearchDependencies } from './types';

const MAX_RESULTS = 20;

function object(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function publicHttpUrl(value: unknown): string | null {
  const raw = text(value);
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function normalizedLimit(value: number | undefined): number {
  const limit = value ?? 10;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_RESULTS) {
    throw new ExtractionError('invalid_request', `Limit must be an integer from 1 to ${MAX_RESULTS}.`, 400);
  }
  return limit;
}

function resultUrl(value: string | undefined, query: string): string {
  if (value) {
    const safe = publicHttpUrl(value);
    if (safe) return safe;
  }
  return `https://api.webstractor.com/v1/x/users?q=${encodeURIComponent(query)}`;
}

function endpoint(query: string, limit: number): URL {
  const url = new URL('https://api.fxtwitter.com/2/typeahead');
  url.searchParams.set('q', query);
  url.searchParams.set('count', String(limit));
  return url;
}

function profileItem(value: unknown): ExtractedItem | null {
  const profile = object(value);
  const id = text(profile?.id);
  const handle = text(profile?.screen_name);
  const name = text(profile?.name) || handle;
  if (!id || !/^[A-Za-z0-9_]{1,15}$/.test(handle)) return null;
  const biography = text(profile?.description);
  const avatar = publicHttpUrl(profile?.avatar_url);
  const banner = publicHttpUrl(profile?.banner_url);
  const verification = object(profile?.verification);
  const canonicalUrl = `https://x.com/${handle}`;
  const media = [
    ...(avatar ? [{ type: 'image' as const, url: avatar, alt: `${name} profile image` }] : []),
    ...(banner ? [{ type: 'image' as const, url: banner, alt: `${name} profile banner` }] : []),
  ];
  return {
    type: 'profile',
    source: 'x',
    id,
    url: canonicalUrl,
    title: `${name} (@${handle})`,
    author: `${name} (@${handle})`,
    publishedAt: null,
    content: biography,
    media,
    attributes: {
      handle: `@${handle}`,
      ...(biography ? { biography } : {}),
      ...(typeof verification?.verified === 'boolean' ? { verified: verification.verified } : {}),
    },
    items: [],
  };
}

function markdown(query: string, items: ExtractedItem[]): string {
  return [
    `# X user search results for ${escapeMarkdown(query)}`,
    ...items.map((item, index) => [
      `${index + 1}. [${escapeMarkdown(item.title ?? 'X profile')}](${item.url})`,
      item.attributes.biography ? `   ${escapeMarkdown(item.attributes.biography)}` : '',
    ].filter(Boolean).join('\n\n')),
  ].join('\n\n');
}

/** Search public X profiles through one anonymous, bounded public representation. */
export async function searchXUsers(
  rawQuery: string,
  dependencies: XUserSearchDependencies = {},
): Promise<ExtractionResult> {
  const query = normalizeSearchQuery(rawQuery);
  const limit = normalizedLimit(dependencies.limit);
  const response = await fetchPublicPage(
    endpoint(query, limit),
    dependencies.fetcher,
    'application/json',
    {},
    undefined,
    8_000,
  );
  let payload: Record<string, unknown>;
  try {
    payload = object(JSON.parse(response.body)) ?? {};
  } catch {
    throw new ExtractionError('upstream_error', 'X user search returned an invalid public response.', 502);
  }
  const users = Array.isArray(payload.users) ? payload.users : [];
  const seen = new Set<string>();
  const items = users
    .map(profileItem)
    .filter((item): item is ExtractedItem => item !== null)
    .filter((item) => seen.has(item.url.toLowerCase()) ? false : (seen.add(item.url.toLowerCase()), true))
    .slice(0, limit);
  const id = await stableSearchId('x-user-search', {
    query: query.toLocaleLowerCase('en-US'),
    limit,
  });
  return {
    type: 'feed',
    source: 'x',
    id,
    url: resultUrl(dependencies.resultUrl, query),
    title: `X user search results for ${query}`,
    author: null,
    publishedAt: null,
    content: markdown(query, items),
    media: [],
    attributes: { feedType: 'x-user-search', query, resultCount: items.length },
    items,
    method: 'x-user-search-json',
  };
}
