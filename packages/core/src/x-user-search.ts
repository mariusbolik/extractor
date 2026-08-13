import { ExtractionError } from './errors';
import { X_PROFILE_QUERY } from './adapters/x-profile';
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

function exactHandle(query: string): string | null {
  const handle = query.replace(/^@/, '');
  return /^[A-Za-z0-9_]{1,15}$/.test(handle) ? handle : null;
}

function profileEndpoint(handle: string): URL {
  const url = new URL(`https://api.x.com/graphql/${X_PROFILE_QUERY.id}/${X_PROFILE_QUERY.name}`);
  url.searchParams.set('variables', JSON.stringify({ screen_name: handle }));
  url.searchParams.set('features', JSON.stringify(X_PROFILE_QUERY.features));
  url.searchParams.set('fieldToggles', JSON.stringify(X_PROFILE_QUERY.fieldToggles));
  return url;
}

function graphqlProfileItem(value: unknown): ExtractedItem | null {
  const profile = object(value);
  if (!profile || profile.__typename !== 'User') return null;
  const id = text(profile.rest_id);
  const core = object(profile.core);
  const legacy = object(profile.legacy);
  const handle = text(core?.screen_name) || text(legacy?.screen_name);
  const name = text(core?.name) || text(legacy?.name) || handle;
  if (!id || !/^[A-Za-z0-9_]{1,15}$/.test(handle)) return null;
  const biography = text(object(profile.profile_bio)?.description) || text(legacy?.description);
  const avatar = publicHttpUrl(object(profile.avatar)?.image_url ?? legacy?.profile_image_url_https);
  const banner = publicHttpUrl(object(profile.banner)?.image_url ?? legacy?.profile_banner_url);
  const canonicalUrl = `https://x.com/${handle}`;
  return {
    type: 'profile',
    source: 'x',
    id,
    url: canonicalUrl,
    title: `${name} (@${handle})`,
    author: `${name} (@${handle})`,
    publishedAt: null,
    content: biography,
    media: [
      ...(avatar ? [{ type: 'image' as const, url: avatar, alt: `${name} profile image` }] : []),
      ...(banner ? [{ type: 'image' as const, url: banner, alt: `${name} profile banner` }] : []),
    ],
    attributes: {
      handle: `@${handle}`,
      ...(biography ? { biography } : {}),
      ...(typeof profile.is_blue_verified === 'boolean'
        ? { verified: profile.is_blue_verified || legacy?.verified === true }
        : typeof legacy?.verified === 'boolean' ? { verified: legacy.verified } : {}),
    },
    items: [],
  };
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

/** Resolve one exact public X handle through the anonymous profile representation. */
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
  if (!dependencies.xGuestFetcher) {
    throw new ExtractionError('upstream_error', 'X profile lookup is unavailable in this runtime.', 502);
  }
  let response: Response;
  try {
    response = await dependencies.xGuestFetcher(
      profileEndpoint(handle),
      {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(8_000),
      },
    );
  } catch (error) {
    if (error instanceof DOMException && error.name === 'TimeoutError') {
      throw new ExtractionError('timeout', 'X profile lookup took too long to respond.', 504);
    }
    throw new ExtractionError('upstream_error', 'X profile lookup could not be reached.', 502);
  }
  if (response.status === 429) {
    const retryAfter = Number(response.headers.get('Retry-After') || 60);
    throw new ExtractionError('rate_limited', 'X temporarily rate-limited public profile lookup.', 429, retryAfter);
  }
  if (!response.ok) {
    throw new ExtractionError('upstream_error', 'X profile lookup is temporarily unavailable.', 502);
  }
  let payload: Record<string, unknown>;
  try {
    payload = object(await response.json()) ?? {};
  } catch {
    throw new ExtractionError('upstream_error', 'X profile lookup returned an invalid public response.', 502);
  }
  const graphqlUser = object(object(object(payload.data)?.user)?.result);
  const profile = graphqlProfileItem(graphqlUser);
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
