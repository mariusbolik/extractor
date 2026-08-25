import { ExtractionError } from './errors';
import {
  entityTypes,
  extractionSources,
  PublicExtractJsonExtractionResponseSchema,
  ExtractionResponseSchema,
  PublicJsonExtractionResponseSchema,
} from './schema';

export type ExtractionSource = typeof extractionSources[number];
export type EntityType = typeof entityTypes[number];
export type ExtractionMethod =
  | 'native-markdown'
  | 'pdf-text'
  | 'linkedom'
  | 'metadata'
  | 'blog-list-html'
  | 'product-list-html'
  | 'product-jsonld'
  | 'browser'
  | 'copart-embedded-json'
  | 'amazon-html'
  | 'amazon-search-html'
  | 'amazon-list-html'
  | 'app-store-lookup'
  | 'app-store-html'
  | 'app-store-chart'
  | 'bluesky-api'
  | 'bluesky-rss'
  | 'discovered-feed'
  | 'google-news-rss'
  | 'google-news-html'
  | 'google-news-browser'
  | 'hacker-news-rss'
  | 'hacker-news-algolia'
  | 'google-play-html'
  | 'instagram-embed'
  | 'instagram-profile'
  | 'mastodon-oembed'
  | 'mastodon-rss'
  | 'discourse-rss'
  | 'substack-rss'
  | 'oembed'
  | 'wordpress-json'
  | 'reddit-rss'
  | 'reddit-html'
  | 'shopify-json'
  | 'soundcloud-oembed'
  | 'spotify-oembed'
  | 'tiktok-hydration'
  | 'tiktok-profile-embed'
  | 'tiktok-oembed'
  | 'vimeo-oembed'
  | 'wechat-html'
  | 'wikipedia-rest'
  | 'fxtwitter-api'
  | 'getxapi'
  | 'x-user-search-json'
  | 'finance-search-json'
  | 'finance-movers-json'
  | 'yahoo-finance-chart'
  | 'youtube-atom'
  | 'youtube-oembed'
  | 'web-search-rss'
  | 'web-search-html'
  | 'google-autocomplete-json'
  | 'image-search-openverse'
  | 'image-search-wikimedia'
  | 'video-search-json'
  | 'video-search-html'
  | 'place-search-photon'
  | 'place-search-bing'
  | 'flight-search-json'
  | 'hotel-search-json'
  | 'social-search'
  | 'social-trends'
  | 'intelligence-overview'
  | 'github-trending-html'
  | 'github-search-json'
  | 'hugging-face-json'
  | 'github-advisories-json'
  | 'woocommerce-json';

export interface ExtractedMedia {
  type: 'image' | 'video' | 'audio';
  url: string;
  alt?: string;
  width?: number;
  height?: number;
}

export interface ProductVariant {
  id?: string;
  title: string;
  sku?: string;
  gtin?: string;
  price?: number;
  currency?: string;
  priceDisplay?: string;
  compareAtPrice?: number;
  compareAtPriceDisplay?: string;
  available?: boolean;
}

export interface MarketHistoryPoint {
  timestamp: string;
  open?: number;
  high?: number;
  low?: number;
  close?: number;
  adjustedClose?: number;
  volume?: number;
}

export type FinanceTimeframe = '1d' | '5d' | '1mo' | '3mo' | '6mo' | '1y' | '5y' | 'max';
export type FinanceInterval = '5m' | '15m' | '1d' | '1wk' | '1mo';

export interface MarketEvent {
  type: 'dividend' | 'split';
  timestamp: string;
  amount?: number;
  numerator?: number;
  denominator?: number;
  splitRatio?: string;
}

export type ImageUsage = 'all' | 'commercial' | 'modify' | 'commercial-and-modify';
export type ImageOrientation = 'any' | 'landscape' | 'portrait' | 'square';
export type VideoPlatform = 'any' | 'youtube';
export type VideoSort = 'relevance' | 'date';
export type SocialSearchSort = 'viral' | 'now';
export type TrendMode = 'rising' | 'popular' | 'latest';
export type TrendWindow = '1h' | '24h' | '7d';
export type XSignalSort = 'views' | 'likes' | 'replies' | 'reposts';
export type BlueskyTrendSort = 'trending' | 'posts' | 'newest';
export type RedditTrendSort = 'hot' | 'rising' | 'top' | 'new';
export type HackerNewsTrendSort = 'top' | 'best' | 'active' | 'newest';
export type DevTrendSort = 'rising' | 'top7' | 'top30' | 'fresh';
export type StackOverflowTrendSort = 'hot' | 'votes' | 'activity' | 'newest';
export type SocialTrendLaneSource = 'x' | 'bluesky' | 'reddit' | 'hacker-news' | 'dev' | 'substack' | 'stack-overflow';
export type IntelligenceLaneSource = SocialTrendLaneSource | 'github' | ModelCatalogType | 'security-advisories';
export type FinanceMoverList = 'gainers' | 'losers' | 'active';
export type PlaceType = 'any' | 'house' | 'street' | 'locality' | 'city' | 'county' | 'state' | 'country' | 'other';
export type NewsTimeframe = 'any' | '1h' | '1d' | '7d' | '30d';
export type GitHubTrendTimeframe = '1d' | '7d' | '30d';
export type ModelCatalogType = 'model' | 'dataset' | 'space';
export type ModelSort = 'trending' | 'downloads' | 'likes' | 'newest';
export type SecurityTimeframe = 'any' | '1d' | '7d' | '30d';
export type AdvisorySeverity = 'any' | 'unknown' | 'low' | 'medium' | 'high' | 'critical';
export type AdvisoryEcosystem = 'any' | 'actions' | 'composer' | 'erlang' | 'go' | 'maven' | 'npm' | 'nuget' | 'other' | 'pip' | 'pub' | 'rubygems' | 'rust' | 'swift';

export interface AffectedPackage {
  ecosystem: string;
  name: string;
  vulnerableVersionRange: string;
  firstPatchedVersion?: string;
}
export type FlightTrip = 'one-way' | 'round-trip';
export type AutocompleteType = 'web' | 'shopping' | 'videos' | 'news' | 'images' | 'places' | 'travel';

export interface FlightSegment {
  originCode: string;
  originName: string;
  destinationCode: string;
  destinationName: string;
  departureLocal: string;
  arrivalLocal: string;
  durationMinutes: number;
  marketingCarrier?: string;
  marketingCarrierCode?: string;
  flightNumber?: string;
  operatingCarriers?: string[];
  aircraft?: string;
}

export interface FlightSlice {
  originCode: string;
  destinationCode: string;
  departureLocal: string;
  arrivalLocal: string;
  durationMinutes: number;
  stopCount: number;
  layovers?: string[];
  segments: FlightSegment[];
}
export interface EntityAttributes {
  productType?: 'physical' | 'software' | 'service';
  brand?: string;
  seller?: string;
  category?: string;
  sku?: string;
  gtin?: string;
  tags?: string[];
  price?: number;
  currency?: string;
  priceDisplay?: string;
  compareAtPrice?: number;
  compareAtPriceDisplay?: string;
  availability?: string;
  rating?: number;
  ratingScale?: number;
  reviewCount?: number;
  features?: string[];
  variants?: ProductVariant[];
  softwareVersion?: string;
  operatingSystem?: string;
  contentRating?: string;
  developerUrl?: string;
  publisher?: string;
  publisherUrl?: string;
  handle?: string;
  authorImageUrl?: string;
  contentWarning?: string;
  mediaType?: 'text' | 'image' | 'video' | 'audio' | 'carousel' | 'mixed';
  durationSeconds?: number;
  publishedAtDisplay?: string;
  biography?: string;
  verified?: boolean;
  pronouns?: string[];
  followerCount?: number;
  followingCount?: number;
  postCount?: number;
  trendStatus?: string;
  totalLikeCount?: number;
  feedType?: string;
  autocompleteType?: AutocompleteType;
  query?: string;
  description?: string;
  language?: string;
  modifiedAt?: string;
  wordCount?: number;
  country?: string;
  videoPlatform?: VideoPlatform;
  videoSort?: VideoSort;
  xSignalSort?: XSignalSort;
  socialSearchSort?: SocialSearchSort;
  trendMode?: TrendMode;
  trendWindow?: TrendWindow;
  trendMetric?: number;
  trendMetricLabel?: string;
  trendDelta?: number;
  trendVelocity?: number;
  rankChange?: number;
  trendReason?: string;
  corroborationCount?: number;
  corroboratedSources?: string[];
  videoCreator?: string;
  financeMoverList?: FinanceMoverList;
  site?: string;
  timeframe?: NewsTimeframe;
  usage?: ImageUsage;
  orientation?: ImageOrientation;
  placeType?: PlaceType;
  resultCount?: number;
  license?: string;
  licenseUrl?: string;
  creatorUrl?: string;
  fileType?: string;
  fileName?: string;
  pageCount?: number;
  latitude?: number;
  longitude?: number;
  address?: string;
  street?: string;
  houseNumber?: string;
  postalCode?: string;
  locality?: string;
  region?: string;
  boundingBox?: [number, number, number, number];
  website?: string;
  phoneNumber?: string;
  openingHours?: string;
  openNow?: boolean;
  openStatus?: 'open' | 'closed';
  countryCode?: string;
  attribution?: string;
  tickerSymbol?: string;
  exchange?: string;
  instrumentType?: string;
  sector?: string;
  industry?: string;
  listingCurrency?: string;
  quoteCurrency?: string;
  exchangeRate?: number;
  exchangeRateTimestamp?: string;
  marketPrice?: number;
  previousClose?: number;
  change?: number;
  changePercent?: number;
  dayHigh?: number;
  dayLow?: number;
  fiftyTwoWeekHigh?: number;
  fiftyTwoWeekLow?: number;
  volume?: number;
  timezone?: string;
  historyTimeframe?: FinanceTimeframe;
  historyInterval?: FinanceInterval;
  marketState?: string;
  history?: MarketHistoryPoint[];
  events?: MarketEvent[];
  flightPrice?: number;
  flightCurrency?: string;
  flightPriceDisplay?: string;
  /** Whether this result contains a scheduled itinerary or a date-level fare. */
  flightResultType?: 'itinerary' | 'date-price';
  flightDurationMinutes?: number;
  flightStopCount?: number;
  flightAirlines?: string[];
  flightSlices?: FlightSlice[];
  flightLocationId?: string;
  flightLocationType?: 'city' | 'airport' | 'station';
  flightAirportCode?: string;
  hotelPrice?: number;
  hotelCurrency?: string;
  hotelPriceDisplay?: string;
  hotelRating?: number;
  hotelReviewCount?: number;
  hotelStars?: number;
  hotelCheckIn?: string;
  hotelCheckOut?: string;
  hotelAdults?: number;
  flightTrip?: FlightTrip;
  flightOrigin?: string;
  flightDestination?: string;
  flightDepartureDate?: string;
  flightReturnDate?: string;
  flightAdults?: number;
  hashtags?: string[];
  coauthors?: string[];
  locationName?: string;
  sponsored?: boolean;
  edited?: boolean;
  sensitive?: boolean;
  inReplyToUrl?: string;
  quotedPostUrl?: string;
  likeCount?: number;
  replyCount?: number;
  repostCount?: number;
  shareCount?: number;
  quoteCount?: number;
  viewCount?: number;
  score?: number;
  commentCount?: number;
  answerCount?: number;
  answered?: boolean;
  outboundUrl?: string;
  karma?: number;
  repositoryOwner?: string;
  repositoryName?: string;
  repositoryFullName?: string;
  programmingLanguage?: string;
  starCount?: number;
  forkCount?: number;
  starsInPeriod?: number;
  trendRank?: number;
  trendTimeframe?: GitHubTrendTimeframe;
  modelType?: ModelCatalogType;
  modelId?: string;
  pipelineTag?: string;
  libraryName?: string;
  sdk?: string;
  gated?: boolean;
  downloadCount?: number;
  trendScore?: number;
  advisoryId?: string;
  cveId?: string;
  severity?: AdvisorySeverity;
  cvssScore?: number;
  cvssVector?: string;
  cweIds?: string[];
  affectedPackages?: AffectedPackage[];
  modelSort?: ModelSort;
  ecosystem?: AdvisoryEcosystem;
  identifier?: string;
}

export interface ExtractedItem {
  type: EntityType;
  source: ExtractionSource;
  id: string | null;
  url: string;
  title: string | null;
  author: string | null;
  publishedAt: string | null;
  content: string;
  media: ExtractedMedia[];
  attributes: EntityAttributes;
  items?: ExtractedItem[];
}

export interface ExtractionResult extends ExtractedItem {
  method: ExtractionMethod;
}

export interface PublicExtractionResult extends ExtractedItem {
  schemaVersion: 1;
}

export interface PublicJsonExtractedItem extends Omit<ExtractedItem, 'content' | 'items'> {
  items?: PublicJsonExtractedItem[];
}

export interface PublicJsonExtractionResult extends PublicJsonExtractedItem {
  schemaVersion: 1;
}

export type PublicExtractJsonExtractionResult =
  | PublicExtractionResult
  | PublicJsonExtractionResult;

export function toPublicExtractionResult(result: ExtractionResult): PublicExtractionResult {
  const { method: _method, ...entity } = result;
  const parsed = ExtractionResponseSchema.safeParse({ schemaVersion: 1, ...entity });
  if (!parsed.success) {
    console.error('Extraction result failed schema validation', {
      issues: parsed.error.issues.map((issue) => ({ path: issue.path.join('.'), code: issue.code })),
    });
    throw new ExtractionError('extraction_failed', 'The extracted data did not match the response schema.', 500);
  }
  return parsed.data as PublicExtractionResult;
}

function withoutContent(item: ExtractedItem): PublicJsonExtractedItem {
  const { content: _content, items, ...rest } = item;
  return {
    ...rest,
    ...(items ? { items: items.map(withoutContent) } : {}),
  };
}

/** Serialize schema-v1 JSON without readable content at any nesting depth. */
export function toPublicJsonExtractionResult(result: PublicExtractionResult): PublicJsonExtractionResult {
  const parsed = PublicJsonExtractionResponseSchema.safeParse({
    schemaVersion: result.schemaVersion,
    ...withoutContent(result),
  });
  if (!parsed.success) {
    console.error('Public JSON result failed schema validation', {
      issues: parsed.error.issues.map((issue) => ({ path: issue.path.join('.'), code: issue.code })),
    });
    throw new ExtractionError('extraction_failed', 'The extracted data did not match the JSON response schema.', 500);
  }
  return parsed.data as PublicJsonExtractionResult;
}

/** Keep content for singular extraction entities and omit it for collections. */
export function toPublicExtractJsonExtractionResult(
  result: PublicExtractionResult,
): PublicExtractJsonExtractionResult {
  const candidate = result.type === 'profile' || result.type === 'feed'
    ? { schemaVersion: result.schemaVersion, ...withoutContent(result) }
    : result;
  const parsed = PublicExtractJsonExtractionResponseSchema.safeParse(candidate);
  if (!parsed.success) {
    console.error('Public extraction JSON result failed schema validation', {
      issues: parsed.error.issues.map((issue) => ({ path: issue.path.join('.'), code: issue.code })),
    });
    throw new ExtractionError('extraction_failed', 'The extracted data did not match the JSON response schema.', 500);
  }
  return parsed.data as PublicExtractJsonExtractionResult;
}

export interface ExtractionDependencies {
  fetcher?: typeof fetch;
  /** Optional host transport that adds a server-held credential to fixed, read-only X data requests. */
  getXApiFetcher?: typeof fetch;
  /** Optional host transport for one fixed numeric Copart lot-data request. */
  fetchCopartLot?: (lotNumber: string) => Promise<unknown>;
  /** Optional host transport for the exact Google News RSS request only. */
  googleNewsFetcher?: typeof fetch;
  /** Optional high-cost renderer supplied by the hosting application. */
  renderPageHtml?: (url: URL) => Promise<string>;
  allowBrowser?: () => Promise<boolean>;
  /** Optional topic used by agent tools to select a relevant page section. */
  focus?: string;
}

export interface SearchDependencies {
  fetcher?: typeof fetch;
  /** Public, provider-neutral URL represented by the returned feed. */
  resultUrl?: string;
  /** Search results are ordered by relevance and capped at ten. */
  limit?: number;
  language?: string;
  country?: string;
  /** Optional hostname constraint such as linkedin.com. */
  site?: string;
  /** Restrict discovery to direct PDF document links. */
  filetype?: 'any' | 'pdf';
}

export interface AutocompleteDependencies {
  fetcher?: typeof fetch;
  /** Public, provider-neutral URL represented by the returned feed. */
  resultUrl?: string;
  /** Suggestions are relevance ordered and capped at ten. */
  limit?: number;
  language?: string;
  country?: string;
  /** Suggestion vertical. Default web. `maps` is accepted as an alias of places. */
  type?: AutocompleteType | 'maps';
}

export interface XUserSearchDependencies {
  fetcher?: typeof fetch;
  /** Optional host transport that adds a server-held credential to fixed, read-only X data requests. */
  getXApiFetcher?: typeof fetch;
  /** Public Webstractor URL represented by the returned feed. */
  resultUrl?: string;
  /** User results are capped at twenty. */
  limit?: number;
}

export interface ImageSearchDependencies {
  fetcher?: typeof fetch;
  /** Public, provider-neutral URL represented by the returned feed. */
  resultUrl?: string;
  /** Image results are capped to keep responses and upstream work bounded. */
  limit?: number;
  usage?: ImageUsage;
  orientation?: ImageOrientation;
}

export interface VideoSearchDependencies {
  fetcher?: typeof fetch;
  /** Public, provider-neutral URL represented by the returned feed. */
  resultUrl?: string;
  /** Video results are capped at twenty and use the requested ordering. */
  limit?: number;
  language?: string;
  country?: string;
  platform?: VideoPlatform;
  sort?: VideoSort;
  /** Restrict returned items to an exact public creator name. */
  creator?: string;
}

export interface SocialSearchDependencies {
  fetcher?: typeof fetch;
  /** Optional host transport that adds a server-held credential to fixed, read-only X data requests. */
  getXApiFetcher?: typeof fetch;
  /** Optional host transport that adds a server-held key to fixed, read-only Stack Exchange requests. */
  stackExchangeApiFetcher?: typeof fetch;
  /** Public, provider-neutral URL represented by the returned feed. */
  resultUrl?: string;
  /** Maximum results from each platform. */
  limit?: number;
  language?: string;
  country?: string;
  /** Global discovery behavior. Rising and popular use source-native candidates; latest is newest first. */
  mode?: TrendMode;
  /** Bounded observation window applied to sources that expose one. */
  window?: TrendWindow;
  /** Compatibility alias: viral maps to popular and now maps to latest. */
  sort?: SocialSearchSort;
  /** Injectable clock for deterministic bounded-window discovery. */
  now?: Date;
}

export interface SocialTrendsDependencies {
  fetcher?: typeof fetch;
  /** Optional host transport that adds a server-held credential to fixed, read-only X data requests. */
  getXApiFetcher?: typeof fetch;
  /** Optional host transport that adds a server-held credential to one fixed GitHub repository search. */
  githubApiFetcher?: typeof fetch;
  /** Optional host transport that adds a server-held key to fixed, read-only Stack Exchange requests. */
  stackExchangeApiFetcher?: typeof fetch;
  /** Public, provider-neutral URL represented by the returned feed. */
  resultUrl?: string;
  /** Maximum live signal items from each platform. */
  limit?: number;
  /** Metric used to rank qualifying X candidates. */
  xSort?: XSignalSort;
  /** Global discovery behavior for compatible conversation lanes. */
  mode?: TrendMode;
  /** Bounded observation window for compatible conversation lanes. */
  window?: TrendWindow;
  /** Injectable clock used to enforce rolling-window fixtures deterministically. */
  now?: Date;
}

export interface SocialTrendLaneDependencies extends SocialTrendsDependencies {
  source: SocialTrendLaneSource;
  sort?: string;
}

export interface GitHubTrendsDependencies {
  fetcher?: typeof fetch;
  /** Optional host transport for one fixed, authenticated GitHub repository-search fallback. */
  githubApiFetcher?: typeof fetch;
  /** Public Webstractor URL represented by the returned feed. */
  resultUrl?: string;
  /** Repository trend results are capped at twenty-five. */
  limit?: number;
  timeframe?: GitHubTrendTimeframe;
  programmingLanguage?: string;
  /** Injectable clock used to keep authenticated fallback fixtures deterministic. */
  now?: Date;
}

export interface ModelSearchDependencies {
  fetcher?: typeof fetch;
  resultUrl?: string;
  query?: string;
  limit?: number;
  type?: ModelCatalogType;
  sort?: ModelSort;
}

export interface SecurityAdvisoryDependencies {
  fetcher?: typeof fetch;
  /** Optional host transport for fixed, authenticated GitHub advisory requests. */
  githubApiFetcher?: typeof fetch;
  resultUrl?: string;
  identifier?: string;
  ecosystem?: AdvisoryEcosystem;
  severity?: AdvisorySeverity;
  timeframe?: SecurityTimeframe;
  limit?: number;
  now?: Date;
}

export interface IntelligenceOverviewDependencies {
  fetcher?: typeof fetch;
  getXApiFetcher?: typeof fetch;
  githubApiFetcher?: typeof fetch;
  stackExchangeApiFetcher?: typeof fetch;
  /** Public Webstractor URL represented by the returned feed. */
  resultUrl?: string;
  /** Maximum entries preserved in every child feed. */
  limit?: number;
  /** Metric used to rank qualifying X candidates in the social child feed. */
  xSort?: XSignalSort;
  mode?: TrendMode;
  window?: TrendWindow;
  now?: Date;
}

export interface IntelligenceLaneDependencies {
  fetcher?: typeof fetch;
  getXApiFetcher?: typeof fetch;
  githubApiFetcher?: typeof fetch;
  stackExchangeApiFetcher?: typeof fetch;
  /** Homepage lane to refresh independently. */
  source: IntelligenceLaneSource;
  /** Source-native ranking selected for the lane. */
  sort?: string;
  /** Global conversation discovery behavior. */
  mode?: TrendMode;
  /** Global conversation observation window. */
  window?: TrendWindow;
  /** Used by GitHub and security lanes. */
  timeframe?: string;
  /** Used by the security lane. */
  severity?: string;
  /** Maximum entries returned by the lane. */
  limit?: number;
  now?: Date;
  resultUrl?: string;
}

export interface PlaceSearchDependencies {
  fetcher?: typeof fetch;
  /** Public, provider-neutral URL represented by the returned feed. */
  resultUrl?: string;
  /** Place results are capped to avoid autocomplete-style upstream traffic. */
  limit?: number;
  language?: string;
  country?: string;
  latitude?: number;
  longitude?: number;
  type?: PlaceType;
}

export interface FlightSearchDependencies {
  fetcher?: typeof fetch;
  /** Public, provider-neutral URL represented by the returned feed. */
  resultUrl?: string;
  limit?: number;
  language?: string;
  country?: string;
  currency?: string;
  adults?: number;
  returnDate?: string;
}

export interface HotelSearchDependencies {
  fetcher?: typeof fetch;
  /** Public, provider-neutral URL represented by the returned feed. */
  resultUrl?: string;
  limit?: number;
  language?: string;
  country?: string;
  currency?: string;
  adults?: number;
}

export interface FinanceDependencies {
  fetcher?: typeof fetch;
  /** Public, provider-neutral URL represented by the returned document. */
  resultUrl?: string;
  timeframe?: FinanceTimeframe;
  /** Optional ISO-style quote currency for converted monetary values. */
  quoteCurrency?: string;
}

export interface FinanceSearchDependencies {
  fetcher?: typeof fetch;
  /** Public, provider-neutral URL represented by the returned feed. */
  resultUrl?: string;
  /** Finance matches are relevance ordered and capped at ten. */
  limit?: number;
  /** Defaults to equities so existing clients retain their current result set. */
  instrument?: 'equity' | 'crypto';
}

export interface FinanceMoversDependencies {
  fetcher?: typeof fetch;
  /** Public, provider-neutral URL represented by the returned feed. */
  resultUrl?: string;
  /** Daily market lists are capped at ten equities. */
  limit?: number;
  /** Defaults to the largest daily percentage gainers. */
  list?: FinanceMoverList;
}

export type OutputFormat = 'json' | 'markdown';
