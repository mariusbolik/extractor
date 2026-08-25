import { parseHTML } from 'linkedom';
import { ExtractionError } from '../errors';
import { fetchPublicPage } from '../fetch';
import { escapeMarkdown } from '../markdown';
import type { ExtractedItem, StackOverflowTrendSort, TrendMode } from '../types';

const STACK_EXCHANGE_API_ORIGIN = 'https://api.stackexchange.com';
const MAX_TREND_CANDIDATES = 50;

interface StackOverflowTrendOptions {
  fromDate?: Date;
  quality?: 'engaged' | 'latest';
}

type JsonObject = Record<string, unknown>;

function object(value: unknown): JsonObject | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as JsonObject : null;
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function integer(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) ? value : undefined;
}

function nonNegativeInteger(value: unknown): number | undefined {
  const number = integer(value);
  return number !== undefined && number >= 0 ? number : undefined;
}

function decodeHtml(value: unknown): string {
  const raw = text(value);
  if (!raw) return '';
  const { document } = parseHTML(`<html><body><span>${raw}</span></body></html>`);
  return document.querySelector('span')?.textContent?.trim() ?? raw;
}

function publicUrl(value: unknown, hostname: string): string | null {
  const raw = text(value);
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' && (url.hostname === hostname || url.hostname.endsWith(`.${hostname}`))
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

function imageUrl(value: unknown): string | null {
  const raw = text(value);
  try {
    const url = new URL(raw);
    return url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

/** Normalize one Stack Overflow question returned by the public Stack Exchange API. */
export function stackOverflowQuestionItem(value: unknown): ExtractedItem | null {
  const question = object(value);
  const owner = object(question?.owner);
  const id = nonNegativeInteger(question?.question_id);
  const title = decodeHtml(question?.title);
  const url = publicUrl(question?.link, 'stackoverflow.com');
  if (id === undefined || !title || !url) return null;

  const author = decodeHtml(owner?.display_name) || null;
  const authorUrl = publicUrl(owner?.link, 'stackoverflow.com');
  const authorImage = imageUrl(owner?.profile_image);
  const created = nonNegativeInteger(question?.creation_date);
  const tags = Array.isArray(question?.tags) ? question.tags.map(text).filter(Boolean).slice(0, 20) : [];
  const score = integer(question?.score);
  const answers = nonNegativeInteger(question?.answer_count);

  return {
    type: 'post',
    source: 'stack-overflow',
    id: String(id),
    url,
    title,
    author,
    publishedAt: created === undefined ? null : new Date(created * 1_000).toISOString(),
    content: [
      `# ${escapeMarkdown(title)}`,
      author ? `Asked by ${authorUrl ? `[${escapeMarkdown(author)}](${authorUrl})` : escapeMarkdown(author)}` : '',
      `[Open on Stack Overflow](${url})`,
    ].filter(Boolean).join('\n\n'),
    media: [],
    attributes: {
      ...(authorImage ? { authorImageUrl: authorImage } : {}),
      ...(tags.length ? { tags } : {}),
      ...(score !== undefined ? { score } : {}),
      ...(answers !== undefined ? { answerCount: answers } : {}),
      ...(typeof question?.is_answered === 'boolean' ? { answered: question.is_answered } : {}),
      ...(nonNegativeInteger(question?.view_count) !== undefined ? { viewCount: nonNegativeInteger(question?.view_count)! } : {}),
      mediaType: 'text',
    },
  };
}

async function fetchQuestions(url: URL, limit: number, fetcher: typeof fetch): Promise<ExtractedItem[]> {
  const page = await fetchPublicPage(url, fetcher, 'application/json');
  let payload: JsonObject;
  try {
    payload = object(JSON.parse(page.body)) ?? {};
  } catch {
    throw new ExtractionError('upstream_error', 'Stack Exchange returned invalid public question data.', 502);
  }

  const errorMessage = text(payload.error_message);
  if (errorMessage) {
    const status = nonNegativeInteger(payload.error_id) === 502 ? 429 : 502;
    throw new ExtractionError(status === 429 ? 'rate_limited' : 'upstream_error', 'Stack Exchange could not return public questions.', status, status === 429 ? 60 : undefined);
  }
  const backoff = nonNegativeInteger(payload.backoff);
  if (backoff && backoff > 0) {
    throw new ExtractionError('rate_limited', 'Stack Exchange requested a temporary public API backoff.', 429, backoff);
  }
  if (nonNegativeInteger(payload.quota_remaining) === 0) {
    throw new ExtractionError('rate_limited', 'The Stack Exchange public API quota is temporarily exhausted.', 429, 60);
  }

  const items = Array.isArray(payload.items) ? payload.items : [];
  return items.map(stackOverflowQuestionItem).filter((item): item is ExtractedItem => item !== null).slice(0, limit);
}

/** Search current public Stack Overflow questions by topic. */
export async function searchStackOverflow(
  query: string,
  limit: number,
  fetcher: typeof fetch,
  mode: TrendMode = 'popular',
): Promise<ExtractedItem[]> {
  const url = new URL('/2.3/search/advanced', STACK_EXCHANGE_API_ORIGIN);
  url.searchParams.set('site', 'stackoverflow');
  url.searchParams.set('q', query);
  url.searchParams.set('pagesize', String(limit));
  url.searchParams.set('sort', mode === 'latest' ? 'creation' : mode === 'rising' ? 'activity' : 'votes');
  url.searchParams.set('order', 'desc');
  return fetchQuestions(url, limit, fetcher);
}

/** Return one public Stack Overflow question ranking. */
export async function discoverStackOverflowTrends(
  limit: number,
  fetcher: typeof fetch,
  sort: StackOverflowTrendSort = 'hot',
  options: StackOverflowTrendOptions = {},
): Promise<ExtractedItem[]> {
  const candidateLimit = options.quality
    ? Math.min(MAX_TREND_CANDIDATES, Math.max(limit * 6, 30))
    : limit;
  const url = new URL('/2.3/questions', STACK_EXCHANGE_API_ORIGIN);
  url.searchParams.set('site', 'stackoverflow');
  url.searchParams.set('pagesize', String(candidateLimit));
  url.searchParams.set('sort', sort === 'newest' ? 'creation' : sort);
  url.searchParams.set('order', 'desc');
  if (options.fromDate && Number.isFinite(options.fromDate.getTime())) {
    url.searchParams.set('fromdate', String(Math.floor(options.fromDate.getTime() / 1_000)));
  }
  const items = await fetchQuestions(url, candidateLimit, fetcher);
  if (!options.quality) return items.slice(0, limit);
  return items.filter((item) => {
    const score = item.attributes.score ?? 0;
    if (options.quality === 'latest') return score >= 0;
    const answers = item.attributes.answerCount ?? 0;
    const views = item.attributes.viewCount ?? 0;
    return score > 0 && (answers > 0 || views >= 50);
  }).slice(0, limit);
}
