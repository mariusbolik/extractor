import { ExtractionError } from './errors';
import { fetchPublicPage } from './fetch';
import { autocompleteFlightLocations } from './flights';
import { stableSearchId } from './identity';
import { escapeMarkdown } from './markdown';
import { normalizeChoice, normalizeCountryCode, normalizeLanguageTag } from './options';
import { normalizeSearchQuery } from './search';
import type { AutocompleteDependencies, AutocompleteType, ExtractedItem, ExtractionResult } from './types';

const MAX_RESULTS = 10;
const AUTOCOMPLETE_TIMEOUT_MS = 4_000;
export const AUTOCOMPLETE_TYPES = ['web', 'shopping', 'videos', 'news', 'images', 'places', 'travel'] as const;
const AUTOCOMPLETE_TYPE_ALIASES: Record<string, AutocompleteType> = { maps: 'places' };
const SUGGESTION_PATHS: Record<AutocompleteType, string> = {
  web: '/v1/search',
  shopping: '/v1/search',
  videos: '/v1/videos',
  news: '/v1/news',
  images: '/v1/images',
  places: '/v1/places',
  travel: '/v1/flights/autocomplete',
};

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

/** Normalize a public autocomplete type, treating maps as places. */
export function normalizeAutocompleteType(value: string | undefined): AutocompleteType {
  const candidate = value === undefined ? 'web' : value.trim();
  const resolved = AUTOCOMPLETE_TYPE_ALIASES[candidate] ?? candidate;
  return normalizeChoice(resolved, AUTOCOMPLETE_TYPES, 'web', 'Type');
}

function firefoxSuggestEndpoint(query: string, language: string, country: string, dataset?: string): URL {
  // This fixed, unauthenticated representation needs no browser cookies,
  // copied session state, API key, or caller-controlled upstream destination.
  const endpoint = new URL('https://suggestqueries.google.com/complete/search');
  endpoint.searchParams.set('client', 'firefox');
  endpoint.searchParams.set('q', query);
  if (dataset) endpoint.searchParams.set('ds', dataset);
  endpoint.searchParams.set('hl', language);
  endpoint.searchParams.set('gl', country.toLowerCase());
  // The default representation may otherwise declare and emit a legacy
  // single-byte charset, corrupting non-ASCII queries and suggestions.
  endpoint.searchParams.set('ie', 'utf-8');
  endpoint.searchParams.set('oe', 'utf-8');
  endpoint.searchParams.set('safe', 'active');
  return endpoint;
}

function localSuggestEndpoint(query: string, language: string, country: string): URL {
  const endpoint = new URL('https://www.google.com/complete/s');
  endpoint.searchParams.set('q', query);
  endpoint.searchParams.set('client', 'gws-wiz-local');
  endpoint.searchParams.set('xssi', 't');
  endpoint.searchParams.set('hl', language);
  endpoint.searchParams.set('gl', country.toLowerCase());
  return endpoint;
}

function suggestEndpoint(query: string, language: string, country: string, type: AutocompleteType): URL {
  if (type === 'shopping') return firefoxSuggestEndpoint(query, language, country, 'sh');
  if (type === 'videos') return firefoxSuggestEndpoint(query, language, country, 'yt');
  if (type === 'news') return firefoxSuggestEndpoint(query, language, country, 'n');
  if (type === 'images') return firefoxSuggestEndpoint(query, language, country, 'i');
  if (type === 'places') return localSuggestEndpoint(query, language, country);
  return firefoxSuggestEndpoint(query, language, country);
}

function decodeSuggestion(raw: string): string {
  const withoutMarkup = raw.replace(/<[^>]+>/g, '');
  const decoded = withoutMarkup
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
  // Some shopping rows concatenate the same SKU twice without a separator.
  if (decoded.length >= 8 && decoded.length % 2 === 0) {
    const half = decoded.length / 2;
    const left = decoded.slice(0, half);
    if (left === decoded.slice(half)) return left;
  }
  return decoded;
}

function collectSuggestionStrings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const output: string[] = [];
  for (const entry of value) {
    if (typeof entry === 'string') {
      output.push(entry);
      continue;
    }
    if (Array.isArray(entry) && typeof entry[0] === 'string') output.push(entry[0]);
  }
  return output;
}

function parseSuggestions(body: string, language: string): string[] {
  const payload = body.replace(/^\)\]\}'\s*/, '');
  let value: unknown;
  try {
    value = JSON.parse(payload);
  } catch {
    throw new ExtractionError('upstream_error', 'Autocomplete returned malformed data.', 502);
  }

  const rows = Array.isArray(value)
    ? collectSuggestionStrings(value[1]).length > 0
      ? collectSuggestionStrings(value[1])
      : collectSuggestionStrings(value[0])
    : [];
  if (!Array.isArray(value) || (value[0] === undefined && value[1] === undefined)) {
    throw new ExtractionError('upstream_error', 'Autocomplete returned an unexpected response.', 502);
  }

  const seen = new Set<string>();
  const output: string[] = [];
  for (const raw of rows) {
    const suggestion = decodeSuggestion(raw);
    if (!suggestion || suggestion.length > 200) continue;
    const key = suggestion.toLocaleLowerCase(language);
    if (seen.has(key)) continue;
    seen.add(key);
    output.push(suggestion);
  }
  return output;
}

function suggestionUrl(suggestion: string, language: string, country: string, type: AutocompleteType): string {
  const url = new URL(SUGGESTION_PATHS[type], 'https://api.webstractor.com');
  url.searchParams.set('q', suggestion);
  if (language !== 'en-US') url.searchParams.set('language', language);
  if (country !== 'US') url.searchParams.set('country', country);
  return url.toString();
}

function markdown(query: string, items: ExtractedItem[], type: AutocompleteType): string {
  const heading = type === 'web'
    ? `Autocomplete suggestions for ${escapeMarkdown(query)}`
    : `${type[0]!.toUpperCase()}${type.slice(1)} autocomplete suggestions for ${escapeMarkdown(query)}`;
  const lines = items.map((item, index) => `${index + 1}. [${escapeMarkdown(item.title ?? '')}](${item.url})`);
  return [`# ${heading}`, ...lines].join('\n\n');
}

async function fetchSuggestions(
  query: string,
  language: string,
  country: string,
  type: AutocompleteType,
  limit: number,
  fetcher: typeof fetch | undefined,
): Promise<{ suggestions: string[]; method: ExtractionResult['method'] }> {
  if (type === 'travel') {
    const locations = await autocompleteFlightLocations(query, { fetcher, language, country });
    const suggestions = (locations.items ?? [])
      .map((item) => item.title?.replace(/\s+/g, ' ').trim())
      .filter((title): title is string => Boolean(title))
      .slice(0, limit);
    return { suggestions, method: 'flight-search-json' };
  }

  const response = await fetchPublicPage(
    suggestEndpoint(query, language, country, type),
    fetcher,
    'application/json, text/javascript;q=0.9',
    {},
    undefined,
    AUTOCOMPLETE_TIMEOUT_MS,
  );
  if (!/(?:application\/json|text\/javascript|application\/javascript)/i.test(response.contentType)) {
    throw new ExtractionError('upstream_error', 'Autocomplete returned an unexpected response.', 502);
  }
  return {
    suggestions: parseSuggestions(response.body, language).slice(0, limit),
    method: 'google-autocomplete-json',
  };
}

/**
 * Complete a partial public search query through one fixed, anonymous lookup.
 * The provider-specific transport remains private while returned item links
 * lead to the matching Webstractor search contract for the requested type.
 */
export async function autocompleteSearch(
  rawQuery: string,
  dependencies: AutocompleteDependencies = {},
): Promise<ExtractionResult> {
  const query = normalizeSearchQuery(rawQuery);
  const limit = normalizedLimit(dependencies.limit);
  const language = normalizeLanguageTag(dependencies.language, 'en-US');
  const country = normalizeCountryCode(dependencies.country, 'US')!;
  const type = normalizeAutocompleteType(dependencies.type);
  const resultUrl = publicHttpUrl(dependencies.resultUrl)
    ?? `https://api.webstractor.com/v1/autocomplete?q=${encodeURIComponent(query)}`;

  const { suggestions, method } = await fetchSuggestions(
    query,
    language,
    country,
    type,
    limit,
    dependencies.fetcher,
  );
  const items: ExtractedItem[] = suggestions.map((suggestion) => ({
    type: 'document',
    source: 'autocomplete',
    id: null,
    url: suggestionUrl(suggestion, language, country, type),
    title: suggestion,
    author: null,
    publishedAt: null,
    content: suggestion,
    media: [],
    attributes: {},
  }));
  const id = await stableSearchId('autocomplete', {
    query: query.toLocaleLowerCase(language),
    type,
    limit,
    language: language.toLowerCase(),
    country: country.toLowerCase(),
  });
  const title = type === 'web'
    ? `Autocomplete suggestions for ${query}`
    : `${type[0]!.toUpperCase()}${type.slice(1)} autocomplete suggestions for ${query}`;

  return {
    type: 'feed',
    source: 'autocomplete',
    id,
    url: resultUrl,
    title,
    author: null,
    publishedAt: null,
    content: markdown(query, items, type),
    media: [],
    attributes: {
      feedType: 'autocomplete',
      query,
      language,
      country,
      autocompleteType: type,
      resultCount: items.length,
    },
    items,
    method,
  };
}
