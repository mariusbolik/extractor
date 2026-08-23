import { parseHTML } from 'linkedom';
import { ExtractionError } from './errors';
import { fetchPublicPage } from './fetch';
import { stableSearchId } from './identity';
import { escapeMarkdown } from './markdown';
import type {
  ExtractedItem,
  ExtractionMethod,
  ExtractionResult,
  GitHubTrendTimeframe,
  GitHubTrendsDependencies,
} from './types';

export const GITHUB_TREND_TIMEFRAMES = ['1d', '7d', '30d'] as const;

const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 25;
const TRENDING_ORIGIN = 'https://github.com';
const API_ORIGIN = 'https://api.github.com';

type JsonObject = Record<string, unknown>;

function object(value: unknown): JsonObject | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as JsonObject : null;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function count(value: unknown): number | undefined {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value >= 0 ? value : undefined;
  }
  const match = text(value).replace(/,/g, '').match(/^([0-9]+(?:\.[0-9]+)?)\s*([kmb])?$/i);
  if (!match) return undefined;
  const base = Number(match[1]);
  const multiplier = match[2]?.toLowerCase() === 'k'
    ? 1_000
    : match[2]?.toLowerCase() === 'm'
      ? 1_000_000
      : match[2]?.toLowerCase() === 'b'
        ? 1_000_000_000
        : 1;
  const result = Math.round(base * multiplier);
  return Number.isSafeInteger(result) && result >= 0 ? result : undefined;
}

function normalizedLimit(value: number | undefined): number {
  if (value === undefined) return DEFAULT_LIMIT;
  if (!Number.isInteger(value) || value < 1 || value > MAX_LIMIT) {
    throw new ExtractionError('invalid_request', `Limit must be an integer from 1 to ${MAX_LIMIT}.`, 400);
  }
  return value;
}

export function normalizeGitHubTrendTimeframe(value: string | undefined): GitHubTrendTimeframe {
  const candidate = value?.trim() || '1d';
  if (!(GITHUB_TREND_TIMEFRAMES as readonly string[]).includes(candidate)) {
    throw new ExtractionError('invalid_request', 'Timeframe must be one of: 1d, 7d, 30d.', 400);
  }
  return candidate as GitHubTrendTimeframe;
}

export function normalizeProgrammingLanguage(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const candidate = value.replace(/\s+/g, ' ').trim();
  if (!candidate || candidate.length > 50 || !/^[A-Za-z0-9 ._+#-]+$/.test(candidate)) {
    throw new ExtractionError(
      'invalid_request',
      'Programming language must be 1 to 50 letters, numbers, spaces, or ._+#- characters.',
      400,
    );
  }
  return candidate;
}

function timeframeLabel(timeframe: GitHubTrendTimeframe): string {
  if (timeframe === '7d') return 'the last 7 days';
  if (timeframe === '30d') return 'the last 30 days';
  return 'the last day';
}

function trendingSince(timeframe: GitHubTrendTimeframe): 'daily' | 'weekly' | 'monthly' {
  if (timeframe === '7d') return 'weekly';
  if (timeframe === '30d') return 'monthly';
  return 'daily';
}

function languageSlug(language: string): string {
  return language.toLowerCase().replace(/\s+/g, '-');
}

function publicResultUrl(
  resultUrl: string | undefined,
  timeframe: GitHubTrendTimeframe,
  programmingLanguage: string | undefined,
  limit: number,
): string {
  if (resultUrl) {
    try {
      const parsed = new URL(resultUrl);
      if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.toString();
    } catch {
      // Retain the canonical public URL below.
    }
  }
  const url = new URL('/v1/github/trends', 'https://api.webstractor.com');
  url.searchParams.set('timeframe', timeframe);
  if (programmingLanguage) url.searchParams.set('programmingLanguage', programmingLanguage);
  url.searchParams.set('limit', String(limit));
  return url.toString();
}

function repositoryParts(url: URL): { owner: string; name: string; fullName: string } | null {
  if (url.origin !== TRENDING_ORIGIN || url.username || url.password || url.search || url.hash) return null;
  const match = url.pathname.match(/^\/([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9_.-]{1,100})\/?$/);
  if (!match || match[2] === '.' || match[2] === '..') return null;
  return { owner: match[1]!, name: match[2]!, fullName: `${match[1]}/${match[2]}` };
}

function repositoryMarkdown(item: ExtractedItem): string {
  const attributes = item.attributes;
  const metrics = [
    attributes.programmingLanguage ? `Language: ${attributes.programmingLanguage}` : '',
    attributes.starsInPeriod !== undefined
      ? `Stars in ${attributes.trendTimeframe ?? 'period'}: ${attributes.starsInPeriod.toLocaleString('en-US')}`
      : '',
    attributes.starCount !== undefined ? `Total stars: ${attributes.starCount.toLocaleString('en-US')}` : '',
    attributes.forkCount !== undefined ? `Forks: ${attributes.forkCount.toLocaleString('en-US')}` : '',
  ].filter(Boolean);
  return [
    `# ${escapeMarkdown(item.title ?? 'GitHub repository')}`,
    attributes.description ? escapeMarkdown(attributes.description) : '',
    metrics.length ? metrics.join(' · ') : '',
    `[View repository](${item.url})`,
  ].filter(Boolean).join('\n\n');
}

function repositoryItem(
  repository: {
    owner: string;
    name: string;
    fullName: string;
    url: string;
    description?: string;
    programmingLanguage?: string;
    starCount?: number;
    forkCount?: number;
    starsInPeriod?: number;
  },
  rank: number,
  timeframe: GitHubTrendTimeframe,
): ExtractedItem {
  const item: ExtractedItem = {
    type: 'document',
    source: 'github',
    id: repository.fullName,
    url: repository.url,
    title: repository.fullName,
    author: repository.owner,
    publishedAt: null,
    content: '',
    media: [],
    attributes: {
      repositoryOwner: repository.owner,
      repositoryName: repository.name,
      repositoryFullName: repository.fullName,
      trendRank: rank,
      trendTimeframe: timeframe,
      ...(repository.description ? { description: repository.description } : {}),
      ...(repository.programmingLanguage ? { programmingLanguage: repository.programmingLanguage } : {}),
      ...(repository.starCount !== undefined ? { starCount: repository.starCount } : {}),
      ...(repository.forkCount !== undefined ? { forkCount: repository.forkCount } : {}),
      ...(repository.starsInPeriod !== undefined ? { starsInPeriod: repository.starsInPeriod } : {}),
    },
  };
  item.content = repositoryMarkdown(item);
  return item;
}

function countFromElement(element: Element | null): number | undefined {
  return count(element?.textContent ?? '');
}

export function parseGitHubTrendingHtml(
  html: string,
  timeframe: GitHubTrendTimeframe,
  limit = MAX_LIMIT,
): ExtractedItem[] {
  const { document } = parseHTML(html);
  const items: ExtractedItem[] = [];
  for (const article of Array.from(document.querySelectorAll('article.Box-row'))) {
    const anchor = article.querySelector<HTMLAnchorElement>('h2 a[href]');
    if (!anchor) continue;
    let url: URL;
    try {
      url = new URL(anchor.getAttribute('href') ?? '', TRENDING_ORIGIN);
    } catch {
      continue;
    }
    const parts = repositoryParts(url);
    if (!parts) continue;
    url.pathname = `/${parts.owner}/${parts.name}`;
    url.search = '';
    url.hash = '';

    const description = article.querySelector('p')?.textContent?.replace(/\s+/g, ' ').trim() || undefined;
    const programmingLanguage = article.querySelector('[itemprop="programmingLanguage"]')?.textContent?.trim() || undefined;
    const starCount = countFromElement(article.querySelector(`a[href="/${parts.owner}/${parts.name}/stargazers"]`));
    const forkCount = countFromElement(article.querySelector(`a[href="/${parts.owner}/${parts.name}/forks"]`));
    const periodText = Array.from(article.querySelectorAll('span'))
      .map((element) => element.textContent?.replace(/\s+/g, ' ').trim() ?? '')
      .find((value) => /stars?\s+(today|this week|this month)/i.test(value));
    const starsInPeriod = count(periodText?.match(/([0-9][0-9,.]*\s*[kmb]?)/i)?.[1]);

    items.push(repositoryItem({
      ...parts,
      url: url.toString(),
      ...(description ? { description } : {}),
      ...(programmingLanguage ? { programmingLanguage } : {}),
      ...(starCount !== undefined ? { starCount } : {}),
      ...(forkCount !== undefined ? { forkCount } : {}),
      ...(starsInPeriod !== undefined ? { starsInPeriod } : {}),
    }, items.length + 1, timeframe));
    if (items.length >= limit) break;
  }
  return items;
}

async function publicTrendingItems(
  timeframe: GitHubTrendTimeframe,
  programmingLanguage: string | undefined,
  limit: number,
  fetcher: typeof fetch,
): Promise<ExtractedItem[]> {
  const path = programmingLanguage
    ? `/trending/${encodeURIComponent(languageSlug(programmingLanguage))}`
    : '/trending';
  const url = new URL(path, TRENDING_ORIGIN);
  url.searchParams.set('since', trendingSince(timeframe));
  const page = await fetchPublicPage(url, fetcher, 'text/html, application/xhtml+xml;q=0.9');
  return parseGitHubTrendingHtml(page.body, timeframe, limit);
}

function dateCutoff(timeframe: GitHubTrendTimeframe, now: Date): string {
  const days = timeframe === '7d' ? 7 : timeframe === '30d' ? 30 : 1;
  return new Date(now.getTime() - days * 86_400_000).toISOString().replace('.000Z', 'Z');
}

async function authenticatedFallbackItems(
  timeframe: GitHubTrendTimeframe,
  programmingLanguage: string | undefined,
  limit: number,
  now: Date,
  fetcher: typeof fetch,
): Promise<ExtractedItem[]> {
  const endpoint = new URL('/search/repositories', API_ORIGIN);
  const qualifiers = [
    `created:>=${dateCutoff(timeframe, now)}`,
    'stars:>0',
    'fork:false',
    'archived:false',
    ...(programmingLanguage ? [`language:"${programmingLanguage}"`] : []),
  ];
  endpoint.searchParams.set('q', qualifiers.join(' '));
  endpoint.searchParams.set('sort', 'stars');
  endpoint.searchParams.set('order', 'desc');
  endpoint.searchParams.set('per_page', String(limit));
  const page = await fetchPublicPage(endpoint, fetcher, 'application/vnd.github+json');
  let payload: JsonObject;
  try {
    payload = object(JSON.parse(page.body)) ?? {};
  } catch {
    throw new ExtractionError('upstream_error', 'GitHub returned invalid repository trend data.', 502);
  }

  return (Array.isArray(payload.items) ? payload.items : []).flatMap((value, index) => {
    const repository = object(value);
    const ownerData = object(repository?.owner);
    const fullName = text(repository?.full_name);
    const owner = text(ownerData?.login) || fullName.split('/')[0] || '';
    const name = text(repository?.name) || fullName.split('/')[1] || '';
    const rawUrl = text(repository?.html_url);
    let url: URL;
    try {
      url = new URL(rawUrl);
    } catch {
      return [];
    }
    const parts = repositoryParts(url);
    if (!parts || parts.owner.toLowerCase() !== owner.toLowerCase() || parts.name.toLowerCase() !== name.toLowerCase()) return [];
    const starCount = count(repository?.stargazers_count);
    const forkCount = count(repository?.forks_count);
    return [repositoryItem({
      owner,
      name,
      fullName: `${owner}/${name}`,
      url: `https://github.com/${owner}/${name}`,
      ...(text(repository?.description) ? { description: text(repository?.description) } : {}),
      ...(text(repository?.language) ? { programmingLanguage: text(repository?.language) } : {}),
      ...(starCount !== undefined ? { starCount, starsInPeriod: starCount } : {}),
      ...(forkCount !== undefined ? { forkCount } : {}),
    }, index + 1, timeframe)];
  }).slice(0, limit);
}

async function feedResult(
  items: ExtractedItem[],
  method: ExtractionMethod,
  timeframe: GitHubTrendTimeframe,
  programmingLanguage: string | undefined,
  limit: number,
  resultUrl: string | undefined,
  now: Date,
): Promise<ExtractionResult> {
  const scope = programmingLanguage ? ` for ${programmingLanguage}` : '';
  const title = `Trending GitHub repositories${scope} — ${timeframeLabel(timeframe)}`;
  const id = await stableSearchId('github-trends', {
    timeframe,
    programmingLanguage: programmingLanguage?.toLowerCase(),
    limit,
  });
  return {
    type: 'feed',
    source: 'github',
    id,
    url: publicResultUrl(resultUrl, timeframe, programmingLanguage, limit),
    title,
    author: null,
    publishedAt: now.toISOString(),
    content: [
      `# ${escapeMarkdown(title)}`,
      ...items.map((item) => [
        `## ${item.attributes.trendRank}. [${escapeMarkdown(item.title ?? 'Repository')}](${item.url})`,
        item.attributes.description ? escapeMarkdown(item.attributes.description) : '',
        [
          item.attributes.programmingLanguage,
          item.attributes.starsInPeriod !== undefined
            ? `${item.attributes.starsInPeriod.toLocaleString('en-US')} stars in ${timeframe}`
            : '',
          item.attributes.starCount !== undefined
            ? `${item.attributes.starCount.toLocaleString('en-US')} total stars`
            : '',
        ].filter(Boolean).join(' · '),
      ].filter(Boolean).join('\n\n')),
    ].join('\n\n'),
    media: [],
    attributes: {
      feedType: 'github-trends',
      timeframe,
      resultCount: items.length,
      ...(programmingLanguage ? { programmingLanguage } : {}),
    },
    items,
    method,
  };
}

/** Discover current public repository momentum without storing trend history. */
export async function discoverGitHubTrends(
  dependencies: GitHubTrendsDependencies = {},
): Promise<ExtractionResult> {
  const timeframe = normalizeGitHubTrendTimeframe(dependencies.timeframe);
  const programmingLanguage = normalizeProgrammingLanguage(dependencies.programmingLanguage);
  const limit = normalizedLimit(dependencies.limit);
  const now = dependencies.now ?? new Date();
  const fetcher = dependencies.fetcher ?? fetch;

  let primaryItems: ExtractedItem[] | null = null;
  let primaryError: unknown;
  try {
    primaryItems = await publicTrendingItems(timeframe, programmingLanguage, limit, fetcher);
    if (primaryItems.length > 0 || !dependencies.githubApiFetcher) {
      return feedResult(primaryItems, 'github-trending-html', timeframe, programmingLanguage, limit, dependencies.resultUrl, now);
    }
  } catch (error) {
    primaryError = error;
  }

  if (dependencies.githubApiFetcher) {
    try {
      const items = await authenticatedFallbackItems(
        timeframe,
        programmingLanguage,
        limit,
        now,
        dependencies.githubApiFetcher,
      );
      return feedResult(items, 'github-search-json', timeframe, programmingLanguage, limit, dependencies.resultUrl, now);
    } catch {
      if (primaryItems) {
        return feedResult(primaryItems, 'github-trending-html', timeframe, programmingLanguage, limit, dependencies.resultUrl, now);
      }
    }
  }

  if (primaryError) throw primaryError;
  throw new ExtractionError('upstream_error', 'GitHub repository trends are temporarily unavailable.', 502);
}
