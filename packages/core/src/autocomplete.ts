import { ExtractionError } from './errors';
import { fetchPublicPage } from './fetch';
import { stableSearchId } from './identity';
import { escapeMarkdown } from './markdown';
import { normalizeCountryCode, normalizeLanguageTag } from './options';
import { normalizeSearchQuery } from './search';
import type { AutocompleteDependencies, ExtractedItem, ExtractionResult } from './types';

const MAX_RESULTS = 10;
const AUTOCOMPLETE_TIMEOUT_MS = 4_000;

function normalizedLimit(value: number | undefined): number {
  if (value === undefined) return MAX_RESULTS;
  if (!Number.isInteger(value) || value < 1 || value > MAX_RESULTS) {
    throw new ExtractionError('invalid_request', `Limit must be an integer from 1 to ${MAX_RESULTS}.`, 400);
  }
  return value;
}

function publicHttpUrl(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

function autocompleteEndpoint(query: string, language: string, country: string): URL {
  // This fixed, unauthenticated representation needs no browser cookies,
  // copied session state, API key, or caller-controlled upstream destination.
  const endpoint = new URL('https://suggestqueries.google.com/complete/search');
  endpoint.searchParams.set('client', 'firefox');
  endpoint.searchParams.set('q', query);
  endpoint.searchParams.set('hl', language);
  endpoint.searchParams.set('gl', country.toLowerCase());
  // The default representation may otherwise declare and emit a legacy
  // single-byte charset, corrupting non-ASCII queries and suggestions.
  endpoint.searchParams.set('ie', 'utf-8');
  endpoint.searchParams.set('oe', 'utf-8');
  endpoint.searchParams.set('safe', 'active');
  return endpoint;
}

function parseSuggestions(body: string, language: string): string[] {
  let value: unknown;
  try {
    value = JSON.parse(body);
  } catch {
    throw new ExtractionError('upstream_error', 'Autocomplete returned malformed data.', 502);
  }

  const suggestions = Array.isArray(value) && Array.isArray(value[1]) ? value[1] : null;
  if (!suggestions) {
    throw new ExtractionError('upstream_error', 'Autocomplete returned an unexpected response.', 502);
  }

  const seen = new Set<string>();
  const output: string[] = [];
  for (const raw of suggestions) {
    if (typeof raw !== 'string') continue;
    const suggestion = raw.replace(/\s+/g, ' ').trim();
    if (!suggestion || suggestion.length > 200) continue;
    const key = suggestion.toLocaleLowerCase(language);
    if (seen.has(key)) continue;
    seen.add(key);
    output.push(suggestion);
  }
  return output;
}

function suggestionSearchUrl(suggestion: string, language: string, country: string): string {
  const url = new URL('https://api.webstractor.com/v1/search');
  url.searchParams.set('q', suggestion);
  if (language !== 'en-US') url.searchParams.set('language', language);
  if (country !== 'US') url.searchParams.set('country', country);
  return url.toString();
}

function markdown(query: string, items: ExtractedItem[]): string {
  const lines = items.map((item, index) => `${index + 1}. [${escapeMarkdown(item.title ?? '')}](${item.url})`);
  return [`# Autocomplete suggestions for ${escapeMarkdown(query)}`, ...lines].join('\n\n');
}

/**
 * Complete a partial public search query through one fixed, anonymous GET.
 * The provider-specific transport remains private while returned item links
 * lead to Webstractor's provider-neutral web-search endpoint.
 */
export async function autocompleteSearch(
  rawQuery: string,
  dependencies: AutocompleteDependencies = {},
): Promise<ExtractionResult> {
  const query = normalizeSearchQuery(rawQuery);
  const limit = normalizedLimit(dependencies.limit);
  const language = normalizeLanguageTag(dependencies.language, 'en-US');
  const country = normalizeCountryCode(dependencies.country, 'US')!;
  const resultUrl = publicHttpUrl(dependencies.resultUrl)
    ?? `https://api.webstractor.com/v1/autocomplete?q=${encodeURIComponent(query)}`;

  const response = await fetchPublicPage(
    autocompleteEndpoint(query, language, country),
    dependencies.fetcher,
    'application/json, text/javascript;q=0.9',
    {},
    undefined,
    AUTOCOMPLETE_TIMEOUT_MS,
  );
  if (!/(?:application\/json|text\/javascript|application\/javascript)/i.test(response.contentType)) {
    throw new ExtractionError('upstream_error', 'Autocomplete returned an unexpected response.', 502);
  }

  const suggestions = parseSuggestions(response.body, language).slice(0, limit);
  const items: ExtractedItem[] = suggestions.map((suggestion) => ({
    type: 'document',
    source: 'autocomplete',
    id: null,
    url: suggestionSearchUrl(suggestion, language, country),
    title: suggestion,
    author: null,
    publishedAt: null,
    content: suggestion,
    media: [],
    attributes: {},
  }));
  const id = await stableSearchId('autocomplete', {
    query: query.toLocaleLowerCase(language),
    limit,
    language: language.toLowerCase(),
    country: country.toLowerCase(),
  });

  return {
    type: 'feed',
    source: 'autocomplete',
    id,
    url: resultUrl,
    title: `Autocomplete suggestions for ${query}`,
    author: null,
    publishedAt: null,
    content: markdown(query, items),
    media: [],
    attributes: {
      feedType: 'autocomplete',
      query,
      language,
      country,
      resultCount: items.length,
    },
    items,
    method: 'google-autocomplete-json',
  };
}
