import { XMLParser } from 'fast-xml-parser';
import { parseHTML } from 'linkedom';
import { ExtractionError } from '../errors';
import { fetchPublicPage } from '../fetch';
import { escapeMarkdown, htmlFragmentToMarkdown } from '../markdown';
import type { EntityAttributes, ExtractedItem, ExtractionDependencies, ExtractionResult } from '../types';

const HN_ORIGIN = 'https://news.ycombinator.com';
const HN_SEARCH_ORIGIN = 'https://hn.algolia.com';
const HN_RSS_ORIGIN = 'https://hnrss.org';
const MAX_FEED_ITEMS = 30;

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  textNodeName: '#text',
  processEntities: true,
});

type FeedSpec = {
  canonical: URL;
  feedType: string;
  id: string | null;
  rssPath: string;
  title: string;
  query?: string;
  rssParameters?: Record<string, string>;
  algoliaTags?: string;
  algoliaByDate?: boolean;
  algoliaRestrict?: 'url';
};

type HackerNewsTarget =
  | { kind: 'item'; id: string; canonical: URL }
  | { kind: 'user'; username: string; canonical: URL }
  | { kind: 'feed'; spec: FeedSpec }
  | { kind: 'search'; spec: FeedSpec; page: number; numericFilters: string[] };

const STATIC_FEEDS: Record<string, Omit<FeedSpec, 'canonical' | 'id'>> = {
  '': { feedType: 'front_page', rssPath: '/frontpage', title: 'Hacker News front page', algoliaTags: 'front_page' },
  news: { feedType: 'front_page', rssPath: '/frontpage', title: 'Hacker News front page', algoliaTags: 'front_page' },
  front: { feedType: 'front_page', rssPath: '/frontpage', title: 'Hacker News front page', algoliaTags: 'front_page' },
  newest: { feedType: 'newest', rssPath: '/newest', title: 'Newest Hacker News stories', algoliaTags: 'story', algoliaByDate: true },
  best: { feedType: 'best', rssPath: '/best', title: 'Best Hacker News stories' },
  ask: { feedType: 'ask_hn', rssPath: '/ask', title: 'Ask HN', algoliaTags: 'ask_hn', algoliaByDate: true },
  asknew: { feedType: 'ask_hn', rssPath: '/ask', title: 'Newest Ask HN stories', algoliaTags: 'ask_hn', algoliaByDate: true },
  show: { feedType: 'show_hn', rssPath: '/show', title: 'Show HN', algoliaTags: 'show_hn', algoliaByDate: true },
  shownew: { feedType: 'show_hn', rssPath: '/show', title: 'Newest Show HN stories', algoliaTags: 'show_hn', algoliaByDate: true },
  jobs: { feedType: 'jobs', rssPath: '/jobs', title: 'Hacker News jobs', algoliaTags: 'job', algoliaByDate: true },
  classic: { feedType: 'classic', rssPath: '/classic', title: 'Hacker News classic' },
  active: { feedType: 'active', rssPath: '/active', title: 'Active Hacker News discussions' },
  launches: { feedType: 'launches', rssPath: '/launches', title: 'Launch HN stories' },
  invited: { feedType: 'invited', rssPath: '/invited', title: 'Invited Hacker News stories' },
  pool: { feedType: 'pool', rssPath: '/pool', title: 'Hacker News second-chance pool' },
};

function object(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function list<T>(value: T | T[] | undefined): T[] {
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}

function text(value: unknown): string {
  if (typeof value === 'string' || typeof value === 'number') return String(value).trim();
  const record = object(value);
  return record ? text(record['#text']) : '';
}

function nonNegativeInteger(value: unknown): number | undefined {
  const raw = typeof value === 'number' ? value : text(value);
  if (raw === '') return undefined;
  const number = typeof raw === 'number' ? raw : Number(raw);
  return Number.isSafeInteger(number) && number >= 0 ? number : undefined;
}

function isoDate(value: unknown): string | null {
  const timestamp = Date.parse(text(value));
  return Number.isNaN(timestamp) ? null : new Date(timestamp).toISOString();
}

function publicHttpUrl(value: unknown, base?: string): string | null {
  const raw = text(value);
  if (!raw) return null;
  try {
    const url = new URL(raw, base);
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function username(value: string | null): string | null {
  const candidate = value?.trim() ?? '';
  return /^[A-Za-z0-9_-]{1,64}$/.test(candidate) ? candidate : null;
}

function itemId(value: string | null): string | null {
  const candidate = value?.trim() ?? '';
  return /^\d{1,20}$/.test(candidate) ? candidate : null;
}

function canonicalItemUrl(id: string): string {
  return `${HN_ORIGIN}/item?id=${id}`;
}

function canonicalUserUrl(handle: string): string {
  return `${HN_ORIGIN}/user?id=${encodeURIComponent(handle)}`;
}

function boundedPage(value: string | null): number {
  if (value === null || value === '') return 0;
  const page = Number(value);
  return Number.isInteger(page) && page >= 0 && page <= 49 ? page : 0;
}

function dateFilters(url: URL): string[] {
  const filters: string[] = [];
  const start = url.searchParams.get('dateStart');
  const end = url.searchParams.get('dateEnd');
  const publicTimestamp = /^\d{1,10}(?:\.\d{1,3})?$/;
  if (start && publicTimestamp.test(start)) filters.push(`created_at_i>${start}`);
  if (end && publicTimestamp.test(end)) filters.push(`created_at_i<${end}`);
  return filters;
}

function target(url: URL): HackerNewsTarget {
  const host = url.hostname.toLowerCase();
  if (host === 'hn.algolia.com') {
    const query = (url.searchParams.get('query') || url.searchParams.get('q') || '').replace(/\s+/g, ' ').trim();
    if (!query) throw new ExtractionError('invalid_url', 'Use a Hacker News search URL containing a query.', 400);
    if (query.length > 500) throw new ExtractionError('invalid_url', 'The Hacker News query is too long.', 400);
    if (url.searchParams.get('type') === 'comment') {
      throw new ExtractionError('invalid_url', 'Only Hacker News story searches are supported.', 400);
    }
    const byDate = url.searchParams.get('sort') === 'byDate';
    return {
      kind: 'search',
      page: boundedPage(url.searchParams.get('page')),
      numericFilters: dateFilters(url),
      spec: {
        canonical: url,
        feedType: byDate ? 'story_search_newest' : 'story_search',
        id: query,
        rssPath: '/newest',
        title: `Hacker News stories matching ${query}`,
        query,
        algoliaTags: 'story',
        algoliaByDate: byDate,
      },
    };
  }

  const path = url.pathname.replace(/^\/+|\/+$/g, '').toLowerCase();
  if (path === 'item') {
    const id = itemId(url.searchParams.get('id'));
    if (!id) throw new ExtractionError('invalid_url', 'Use a Hacker News item URL containing a numeric id.', 400);
    return { kind: 'item', id, canonical: new URL(canonicalItemUrl(id)) };
  }
  if (path === 'user') {
    const handle = username(url.searchParams.get('id'));
    if (!handle) throw new ExtractionError('invalid_url', 'Use a Hacker News user URL containing a valid id.', 400);
    return { kind: 'user', username: handle, canonical: new URL(canonicalUserUrl(handle)) };
  }

  const staticFeed = STATIC_FEEDS[path];
  if (staticFeed) {
    return { kind: 'feed', spec: { ...staticFeed, canonical: url, id: staticFeed.feedType } };
  }

  if (path === 'submitted' || path === 'favorites') {
    const handle = username(url.searchParams.get('id'));
    if (!handle) throw new ExtractionError('invalid_url', 'Use a Hacker News listing URL containing a valid user id.', 400);
    const submitted = path === 'submitted';
    return {
      kind: 'feed',
      spec: {
        canonical: url,
        feedType: submitted ? 'user_submissions' : 'user_favorites',
        id: handle,
        rssPath: submitted ? '/submitted' : '/favorites',
        title: submitted ? `Hacker News stories submitted by ${handle}` : `Hacker News stories favorited by ${handle}`,
        rssParameters: { id: handle },
        ...(submitted ? { algoliaTags: `story,author_${handle}`, algoliaByDate: true } : {}),
      },
    };
  }

  if (path === 'from') {
    const site = url.searchParams.get('site')?.trim().toLowerCase() ?? '';
    if (!/^(?=.{1,253}$)[a-z0-9.-]+$/.test(site)) {
      throw new ExtractionError('invalid_url', 'Use a Hacker News from URL containing a valid site.', 400);
    }
    return {
      kind: 'search',
      page: 0,
      numericFilters: [],
      spec: {
        canonical: url,
        feedType: 'site_stories',
        id: site,
        rssPath: '/newest',
        title: `Hacker News stories from ${site}`,
        query: site,
        algoliaTags: 'story',
        algoliaByDate: true,
        algoliaRestrict: 'url',
      },
    };
  }

  throw new ExtractionError('invalid_url', 'This Hacker News URL type is not supported.', 400);
}

function storyMetadata(attributes: EntityAttributes): string {
  return [
    attributes.handle ? `By ${escapeMarkdown(attributes.handle)}` : '',
    attributes.score !== undefined ? `${attributes.score} points` : '',
    attributes.commentCount !== undefined ? `${attributes.commentCount} comments` : '',
  ].filter(Boolean).join(' · ');
}

function storyContent(title: string, canonical: string, body: string, attributes: EntityAttributes): string {
  return [
    `# ${escapeMarkdown(title)}`,
    storyMetadata(attributes),
    body,
    attributes.outboundUrl ? `[Open submitted page](${attributes.outboundUrl})` : '',
    `[View discussion on Hacker News](${canonical})`,
  ].filter(Boolean).join('\n\n');
}

function sanitizedRssBody(description: string, baseUrl: string): string {
  if (!description) return '';
  const { document } = parseHTML(`<html><body><main>${description}</main></body></html>`);
  const main = document.querySelector('main');
  if (!main) return '';
  for (const element of main.querySelectorAll('p')) {
    if (/^(?:Article URL|Comments URL|Points|#\s*Comments):/i.test(element.textContent?.trim() ?? '')) element.remove();
  }
  main.querySelectorAll('hr').forEach((element) => element.remove());
  return htmlFragmentToMarkdown(main.innerHTML, baseUrl);
}

function rssStory(value: unknown): ExtractedItem | null {
  const item = object(value);
  if (!item) return null;
  const description = text(item.description);
  const discussion = publicHttpUrl(item.comments) || publicHttpUrl(item.guid);
  const id = itemId(discussion ? new URL(discussion).searchParams.get('id') : null);
  const title = text(item.title);
  if (!id || !title) return null;
  const canonical = canonicalItemUrl(id);
  const linked = publicHttpUrl(item.link);
  const outboundUrl = linked && linked !== canonical ? linked : undefined;
  const author = text(item['dc:creator']) || null;
  const score = nonNegativeInteger(description.match(/\bPoints:\s*(\d+)/i)?.[1]);
  const commentCount = nonNegativeInteger(description.match(/#?\s*Comments:\s*(\d+)/i)?.[1]);
  const body = sanitizedRssBody(description, canonical);
  const attributes: EntityAttributes = {
    ...(author ? { handle: author } : {}),
    ...(score !== undefined ? { score } : {}),
    ...(commentCount !== undefined ? { commentCount } : {}),
    ...(outboundUrl ? { outboundUrl } : {}),
    mediaType: 'text',
  };
  return {
    type: 'post',
    source: 'hacker-news',
    id,
    url: canonical,
    title,
    author,
    publishedAt: isoDate(item.pubDate),
    content: storyContent(title, canonical, body, attributes),
    media: [],
    attributes,
  };
}

function rssStories(body: string): { title: string; description: string; publishedAt: string | null; items: ExtractedItem[] } {
  let channel: Record<string, unknown> | null;
  try {
    channel = object(object(parser.parse(body))?.rss);
    channel = object(channel?.channel);
  } catch {
    channel = null;
  }
  if (!channel) throw new ExtractionError('upstream_error', 'Hacker News returned an invalid public feed.', 502);
  const items = list(channel.item).map(rssStory).filter((item): item is ExtractedItem => item !== null).slice(0, MAX_FEED_ITEMS);
  if (!items.length) throw new ExtractionError('not_found', 'No public Hacker News stories were found.', 404);
  return {
    title: text(channel.title),
    description: text(channel.description),
    publishedAt: isoDate(channel.lastBuildDate) || items[0]?.publishedAt || null,
    items,
  };
}

function countDescendants(value: unknown): number {
  const children = Array.isArray(value) ? value : [];
  let total = 0;
  const stack = [...children];
  while (stack.length && total < 100_000) {
    const child = object(stack.pop());
    if (!child) continue;
    total += 1;
    if (Array.isArray(child.children)) stack.push(...child.children);
  }
  return total;
}

function algoliaStory(value: unknown): ExtractedItem | null {
  const story = object(value);
  if (!story) return null;
  const id = itemId(text(story.objectID) || text(story.id));
  const title = text(story.title) || text(story.story_title);
  if (!id || !title || story.parent_id !== undefined && story.parent_id !== null) return null;
  const canonical = canonicalItemUrl(id);
  const linked = publicHttpUrl(story.url);
  const outboundUrl = linked && linked !== canonical ? linked : undefined;
  const author = text(story.author) || null;
  const score = nonNegativeInteger(story.points);
  const directCommentCount = nonNegativeInteger(story.num_comments);
  const commentCount = directCommentCount ?? (Array.isArray(story.children) ? countDescendants(story.children) : undefined);
  const rawBody = text(story.story_text) || text(story.text);
  const body = rawBody ? htmlFragmentToMarkdown(rawBody, canonical) : '';
  const attributes: EntityAttributes = {
    ...(author ? { handle: author } : {}),
    ...(score !== undefined ? { score } : {}),
    ...(commentCount !== undefined ? { commentCount } : {}),
    ...(outboundUrl ? { outboundUrl } : {}),
    mediaType: 'text',
  };
  return {
    type: 'post',
    source: 'hacker-news',
    id,
    url: canonical,
    title,
    author,
    publishedAt: isoDate(story.created_at),
    content: storyContent(title, canonical, body, attributes),
    media: [],
    attributes,
  };
}

function feedContent(title: string, items: ExtractedItem[]): string {
  return [
    `# ${escapeMarkdown(title)}`,
    ...items.map((item) => [
      `## [${escapeMarkdown(item.title || 'Hacker News story')}](${item.url})`,
      storyMetadata(item.attributes),
      item.attributes.outboundUrl ? `[Open submitted page](${item.attributes.outboundUrl})` : '',
    ].filter(Boolean).join('\n\n')),
  ].join('\n\n---\n\n');
}

function feedResult(spec: FeedSpec, items: ExtractedItem[], method: 'hacker-news-rss' | 'hacker-news-algolia', sourceTitle?: string, description?: string, publishedAt?: string | null): ExtractionResult {
  const title = sourceTitle || spec.title;
  return {
    type: 'feed',
    source: 'hacker-news',
    id: spec.id,
    url: spec.canonical.toString(),
    title,
    author: null,
    publishedAt: publishedAt || items[0]?.publishedAt || null,
    content: feedContent(title, items),
    media: [],
    attributes: {
      feedType: spec.feedType,
      ...(spec.query ? { query: spec.query } : {}),
      ...(description ? { description } : {}),
      resultCount: items.length,
    },
    items,
    method,
  };
}

function rssUrl(spec: FeedSpec, count = MAX_FEED_ITEMS): URL {
  const url = new URL(spec.rssPath, HN_RSS_ORIGIN);
  url.searchParams.set('count', String(count));
  for (const [key, value] of Object.entries(spec.rssParameters ?? {})) url.searchParams.set(key, value);
  return url;
}

async function rssFeed(spec: FeedSpec, dependencies: ExtractionDependencies, count = MAX_FEED_ITEMS): Promise<ExtractionResult> {
  const response = await fetchPublicPage(
    rssUrl(spec, count),
    dependencies.fetcher ?? fetch,
    'application/rss+xml, application/xml, text/xml;q=0.9',
  );
  const parsed = rssStories(response.body);
  return feedResult(spec, parsed.items.slice(0, count), 'hacker-news-rss', parsed.title, parsed.description, parsed.publishedAt);
}

function algoliaSearchUrl(spec: FeedSpec, page: number, numericFilters: string[]): URL {
  const endpoint = new URL(`/api/v1/${spec.algoliaByDate ? 'search_by_date' : 'search'}`, HN_SEARCH_ORIGIN);
  if (spec.query) endpoint.searchParams.set('query', spec.query);
  if (spec.algoliaTags) endpoint.searchParams.set('tags', spec.algoliaTags);
  endpoint.searchParams.set('hitsPerPage', String(MAX_FEED_ITEMS));
  endpoint.searchParams.set('page', String(page));
  if (numericFilters.length) endpoint.searchParams.set('numericFilters', numericFilters.join(','));
  if (spec.algoliaRestrict) endpoint.searchParams.set('restrictSearchableAttributes', spec.algoliaRestrict);
  return endpoint;
}

async function algoliaSearch(spec: FeedSpec, dependencies: ExtractionDependencies, page = 0, numericFilters: string[] = []): Promise<ExtractionResult> {
  const response = await fetchPublicPage(
    algoliaSearchUrl(spec, page, numericFilters),
    dependencies.fetcher ?? fetch,
    'application/json',
  );
  let payload: Record<string, unknown>;
  try {
    payload = object(JSON.parse(response.body)) ?? {};
  } catch {
    throw new ExtractionError('upstream_error', 'Hacker News returned invalid public search data.', 502);
  }
  const items = list(payload.hits).map(algoliaStory).filter((item): item is ExtractedItem => item !== null).slice(0, MAX_FEED_ITEMS);
  if (!items.length) throw new ExtractionError('not_found', 'No public Hacker News stories were found.', 404);
  return feedResult(spec, items, 'hacker-news-algolia');
}

async function extractItem(id: string, canonical: URL, dependencies: ExtractionDependencies): Promise<ExtractionResult> {
  const response = await fetchPublicPage(
    new URL(`/api/v1/items/${id}`, HN_SEARCH_ORIGIN),
    dependencies.fetcher ?? fetch,
    'application/json',
  );
  let payload: unknown;
  try {
    payload = JSON.parse(response.body);
  } catch {
    throw new ExtractionError('upstream_error', 'Hacker News returned invalid public item data.', 502);
  }
  const story = algoliaStory(payload);
  if (!story) throw new ExtractionError('not_found', 'No public Hacker News story was found.', 404);
  return { ...story, url: canonical.toString(), method: 'hacker-news-algolia' };
}

async function extractUser(handle: string, canonical: URL, dependencies: ExtractionDependencies): Promise<ExtractionResult> {
  const response = await fetchPublicPage(
    new URL(`/api/v1/users/${encodeURIComponent(handle)}`, HN_SEARCH_ORIGIN),
    dependencies.fetcher ?? fetch,
    'application/json',
  );
  let user: Record<string, unknown>;
  try {
    user = object(JSON.parse(response.body)) ?? {};
  } catch {
    throw new ExtractionError('upstream_error', 'Hacker News returned invalid public profile data.', 502);
  }
  const canonicalHandle = username(text(user.username));
  if (!canonicalHandle) throw new ExtractionError('not_found', 'No public Hacker News profile was found.', 404);
  const aboutHtml = text(user.about);
  const biography = aboutHtml ? htmlFragmentToMarkdown(aboutHtml, canonical.toString()) : '';
  const karma = nonNegativeInteger(user.karma);
  let items: ExtractedItem[] = [];
  try {
    const submissions = await rssFeed({
      canonical,
      feedType: 'user_submissions',
      id: canonicalHandle,
      rssPath: '/submitted',
      rssParameters: { id: canonicalHandle },
      title: `Hacker News stories submitted by ${canonicalHandle}`,
    }, dependencies, 20);
    items = submissions.items ?? [];
  } catch {
    // The profile representation is independently useful. A transient feed
    // failure must not hide an otherwise available public HN profile.
  }
  const content = [
    `# ${escapeMarkdown(canonicalHandle)} on Hacker News`,
    biography,
    karma !== undefined ? `Karma: ${karma}` : '',
    `[View profile on Hacker News](${canonical})`,
  ].filter(Boolean).join('\n\n');
  return {
    type: 'profile',
    source: 'hacker-news',
    id: canonicalHandle,
    url: canonical.toString(),
    title: canonicalHandle,
    author: canonicalHandle,
    publishedAt: items[0]?.publishedAt || null,
    content,
    media: [],
    attributes: {
      handle: canonicalHandle,
      ...(biography ? { biography } : {}),
      ...(karma !== undefined ? { karma } : {}),
    },
    items,
    method: 'hacker-news-algolia',
  };
}

/** Extract known public Hacker News stories, profiles, listings, and story searches without browser rendering. */
export async function extractHackerNews(
  url: URL,
  dependencies: ExtractionDependencies = {},
): Promise<ExtractionResult> {
  const parsed = target(url);
  if (parsed.kind === 'item') return extractItem(parsed.id, parsed.canonical, dependencies);
  if (parsed.kind === 'user') return extractUser(parsed.username, parsed.canonical, dependencies);
  if (parsed.kind === 'search') return algoliaSearch(parsed.spec, dependencies, parsed.page, parsed.numericFilters);

  try {
    return await rssFeed(parsed.spec, dependencies);
  } catch (error) {
    if (!parsed.spec.algoliaTags) throw error;
    return algoliaSearch(parsed.spec, dependencies);
  }
}
