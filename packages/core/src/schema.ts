import { z } from 'zod/v4';

export const extractionSources = [
  'web', 'pdf', 'web-search', 'social-search', 'social-trends', 'intelligence-overview', 'model-search', 'security-advisories', 'autocomplete', 'image-search', 'video-search', 'place-search', 'flight-search', 'hotel-search', 'finance', 'amazon', 'app-store', 'bluesky', 'github', 'google-news', 'google-play', 'hacker-news',
  'dev', 'discourse', 'hugging-face', 'instagram', 'mastodon', 'quora', 'reddit', 'shopify', 'stack-overflow', 'substack', 'wechat', 'wikipedia', 'woocommerce', 'soundcloud', 'spotify', 'tiktok', 'vimeo', 'x', 'youtube',
] as const;

export const entityTypes = [
  'document', 'article', 'product', 'post', 'profile', 'video', 'audio', 'feed',
] as const;

const nullableText = z.string().nullable();
const nullableDate = z.iso.datetime({ offset: true }).nullable();
const nonNegativeInteger = z.number().int().nonnegative();
const positiveInteger = z.number().int().positive();

export const MediaSchema = z.strictObject({
  type: z.enum(['image', 'video', 'audio']),
  url: z.url(),
  alt: z.string().optional(),
  width: positiveInteger.optional(),
  height: positiveInteger.optional(),
});

const ProductVariantSchema = z.strictObject({
  id: z.string().optional(),
  title: z.string(),
  sku: z.string().optional(),
  gtin: z.string().optional(),
  price: nonNegativeInteger.optional(),
  currency: z.string().regex(/^[A-Z]{3}$/).optional(),
  priceDisplay: z.string().optional(),
  compareAtPrice: nonNegativeInteger.optional(),
  compareAtPriceDisplay: z.string().optional(),
  available: z.boolean().optional(),
});

const MarketHistoryPointSchema = z.strictObject({
  timestamp: z.iso.datetime({ offset: true }),
  open: z.number().optional(),
  high: z.number().optional(),
  low: z.number().optional(),
  close: z.number().optional(),
  adjustedClose: z.number().optional(),
  volume: nonNegativeInteger.optional(),
});

const MarketEventSchema = z.strictObject({
  type: z.enum(['dividend', 'split']),
  timestamp: z.iso.datetime({ offset: true }),
  amount: z.number().nonnegative().optional(),
  numerator: z.number().positive().optional(),
  denominator: z.number().positive().optional(),
  splitRatio: z.string().optional(),
});

const AffectedPackageSchema = z.strictObject({
  ecosystem: z.string(),
  name: z.string(),
  vulnerableVersionRange: z.string(),
  firstPatchedVersion: z.string().optional(),
});

const FlightSegmentSchema = z.strictObject({
  originCode: z.string().regex(/^[A-Z]{3}$/),
  originName: z.string(),
  destinationCode: z.string().regex(/^[A-Z]{3}$/),
  destinationName: z.string(),
  departureLocal: z.string(),
  arrivalLocal: z.string(),
  durationMinutes: nonNegativeInteger,
  marketingCarrier: z.string().optional(),
  marketingCarrierCode: z.string().optional(),
  flightNumber: z.string().optional(),
  operatingCarriers: z.array(z.string()).optional(),
  aircraft: z.string().optional(),
});

const FlightSliceSchema = z.strictObject({
  originCode: z.string().regex(/^[A-Z]{3}$/),
  destinationCode: z.string().regex(/^[A-Z]{3}$/),
  departureLocal: z.string(),
  arrivalLocal: z.string(),
  durationMinutes: nonNegativeInteger,
  stopCount: nonNegativeInteger,
  layovers: z.array(z.string()).optional(),
  segments: z.array(FlightSegmentSchema).min(1),
});

const genericPageFields = {
  language: z.string().optional(),
  modifiedAt: z.iso.datetime({ offset: true }).optional(),
  wordCount: nonNegativeInteger.optional(),
};

const trendFields = {
  trendMode: z.enum(['rising', 'popular', 'latest']).optional(),
  trendWindow: z.enum(['1h', '24h', '7d']).optional(),
  trendMetric: z.number().nonnegative().optional(),
  trendMetricLabel: z.string().optional(),
  trendDelta: z.number().optional(),
  trendVelocity: z.number().optional(),
  rankChange: z.number().int().optional(),
  trendReason: z.string().optional(),
  corroborationCount: positiveInteger.optional(),
  corroboratedSources: z.array(z.string()).max(20).optional(),
};

const DocumentAttributesSchema = z.strictObject({
  ...genericPageFields,
  ...trendFields,
  description: z.string().optional(),
  license: z.string().optional(),
  licenseUrl: z.url().optional(),
  creatorUrl: z.url().optional(),
  fileType: z.string().optional(),
  fileName: z.string().optional(),
  pageCount: nonNegativeInteger.optional(),
  tags: z.array(z.string()).optional(),
  orientation: z.enum(['landscape', 'portrait', 'square']).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  rating: z.number().nonnegative().optional(),
  ratingScale: z.number().positive().optional(),
  reviewCount: nonNegativeInteger.optional(),
  openNow: z.boolean().optional(),
  openStatus: z.enum(['open', 'closed']).optional(),
  address: z.string().optional(),
  street: z.string().optional(),
  houseNumber: z.string().optional(),
  postalCode: z.string().optional(),
  locality: z.string().optional(),
  region: z.string().optional(),
  country: z.string().optional(),
  boundingBox: z.tuple([
    z.number().min(-180).max(180),
    z.number().min(-90).max(90),
    z.number().min(-180).max(180),
    z.number().min(-90).max(90),
  ]).optional(),
  category: z.string().optional(),
  postCount: nonNegativeInteger.optional(),
  trendStatus: z.string().optional(),
  website: z.url().optional(),
  phoneNumber: z.string().optional(),
  openingHours: z.string().optional(),
  countryCode: z.string().regex(/^[A-Z]{2}$/).optional(),
  tickerSymbol: z.string().optional(),
  exchange: z.string().optional(),
  // Market listings can use an exchange-specific subunit marker such as GBp.
  // Product and variant currencies remain strict uppercase codes.
  currency: z.string().regex(/^[A-Za-z0-9._-]{1,12}$/).optional(),
  instrumentType: z.string().optional(),
  sector: z.string().optional(),
  industry: z.string().optional(),
  listingCurrency: z.string().regex(/^[A-Za-z]{3}$/).optional(),
  quoteCurrency: z.string().regex(/^[A-Z]{3}$/).optional(),
  exchangeRate: z.number().positive().optional(),
  exchangeRateTimestamp: z.iso.datetime().optional(),
  marketPrice: z.number().optional(),
  previousClose: z.number().optional(),
  change: z.number().optional(),
  changePercent: z.number().optional(),
  dayHigh: z.number().optional(),
  dayLow: z.number().optional(),
  fiftyTwoWeekHigh: z.number().optional(),
  fiftyTwoWeekLow: z.number().optional(),
  volume: nonNegativeInteger.optional(),
  timezone: z.string().optional(),
  historyTimeframe: z.enum(['1d', '5d', '1mo', '3mo', '6mo', '1y', '5y', 'max']).optional(),
  historyInterval: z.enum(['5m', '15m', '1d', '1wk', '1mo']).optional(),
  marketState: z.string().optional(),
  history: z.array(MarketHistoryPointSchema).max(512).optional(),
  events: z.array(MarketEventSchema).max(128).optional(),
  flightPrice: nonNegativeInteger.optional(),
  flightCurrency: z.string().regex(/^[A-Z]{3}$/).optional(),
  flightPriceDisplay: z.string().optional(),
  flightResultType: z.enum(['itinerary', 'date-price']).optional(),
  flightDurationMinutes: nonNegativeInteger.optional(),
  flightStopCount: nonNegativeInteger.optional(),
  flightAirlines: z.array(z.string()).optional(),
  flightSlices: z.array(FlightSliceSchema).min(1).optional(),
  flightLocationId: z.string().optional(),
  flightLocationType: z.enum(['city', 'airport', 'station']).optional(),
  flightAirportCode: z.string().regex(/^[A-Z]{3}$/).optional(),
  hotelPrice: nonNegativeInteger.optional(),
  hotelCurrency: z.string().regex(/^[A-Z]{3}$/).optional(),
  hotelPriceDisplay: z.string().optional(),
  hotelRating: z.number().positive().max(5).optional(),
  hotelReviewCount: nonNegativeInteger.optional(),
  hotelStars: z.number().int().min(1).max(5).optional(),
  hotelCheckIn: z.string().optional(),
  hotelCheckOut: z.string().optional(),
  hotelAdults: positiveInteger.optional(),
  repositoryOwner: z.string().optional(),
  repositoryName: z.string().optional(),
  repositoryFullName: z.string().optional(),
  programmingLanguage: z.string().optional(),
  starCount: nonNegativeInteger.optional(),
  forkCount: nonNegativeInteger.optional(),
  starsInPeriod: nonNegativeInteger.optional(),
  trendRank: positiveInteger.optional(),
  trendTimeframe: z.enum(['1d', '7d', '30d']).optional(),
  modelType: z.enum(['model', 'dataset', 'space']).optional(),
  modelId: z.string().optional(),
  pipelineTag: z.string().optional(),
  libraryName: z.string().optional(),
  sdk: z.string().optional(),
  gated: z.boolean().optional(),
  downloadCount: nonNegativeInteger.optional(),
  likeCount: nonNegativeInteger.optional(),
  trendScore: z.number().nonnegative().optional(),
  advisoryId: z.string().optional(),
  cveId: z.string().optional(),
  severity: z.enum(['unknown', 'low', 'medium', 'high', 'critical']).optional(),
  cvssScore: z.number().nonnegative().max(10).optional(),
  cvssVector: z.string().optional(),
  cweIds: z.array(z.string()).optional(),
  affectedPackages: z.array(AffectedPackageSchema).max(100).optional(),
});
const ArticleAttributesSchema = z.strictObject({
  ...genericPageFields,
  ...trendFields,
  publisher: z.string().optional(),
  publisherUrl: z.url().optional(),
  description: z.string().optional(),
  authorImageUrl: z.url().optional(),
  tags: z.array(z.string()).optional(),
  likeCount: nonNegativeInteger.optional(),
  repostCount: nonNegativeInteger.optional(),
  commentCount: nonNegativeInteger.optional(),
  license: z.string().optional(),
  licenseUrl: z.url().optional(),
});
const ProductAttributesSchema = z.strictObject({
  productType: z.enum(['physical', 'software', 'service']).optional(),
  brand: z.string().optional(),
  seller: z.string().optional(),
  category: z.string().optional(),
  sku: z.string().optional(),
  gtin: z.string().optional(),
  tags: z.array(z.string()).optional(),
  price: nonNegativeInteger.optional(),
  currency: z.string().regex(/^[A-Z]{3}$/).optional(),
  priceDisplay: z.string().optional(),
  compareAtPrice: nonNegativeInteger.optional(),
  compareAtPriceDisplay: z.string().optional(),
  availability: z.string().optional(),
  rating: z.number().nonnegative().optional(),
  ratingScale: z.number().positive().optional(),
  reviewCount: nonNegativeInteger.optional(),
  features: z.array(z.string()).optional(),
  variants: z.array(ProductVariantSchema).optional(),
  softwareVersion: z.string().optional(),
  operatingSystem: z.string().optional(),
  contentRating: z.string().optional(),
  developerUrl: z.url().optional(),
});
const PostAttributesSchema = z.strictObject({
  ...trendFields,
  handle: z.string().optional(),
  authorImageUrl: z.url().optional(),
  language: z.string().optional(),
  verified: z.boolean().optional(),
  contentWarning: z.string().optional(),
  mediaType: z.enum(['text', 'image', 'video', 'audio', 'carousel', 'mixed']).optional(),
  durationSeconds: nonNegativeInteger.optional(),
  hashtags: z.array(z.string()).optional(),
  tags: z.array(z.string()).optional(),
  coauthors: z.array(z.string()).optional(),
  locationName: z.string().optional(),
  sponsored: z.boolean().optional(),
  edited: z.boolean().optional(),
  sensitive: z.boolean().optional(),
  inReplyToUrl: z.url().optional(),
  quotedPostUrl: z.url().optional(),
  likeCount: nonNegativeInteger.optional(),
  replyCount: nonNegativeInteger.optional(),
  repostCount: nonNegativeInteger.optional(),
  shareCount: nonNegativeInteger.optional(),
  quoteCount: nonNegativeInteger.optional(),
  viewCount: nonNegativeInteger.optional(),
  score: z.number().int().optional(),
  commentCount: nonNegativeInteger.optional(),
  answerCount: nonNegativeInteger.optional(),
  answered: z.boolean().optional(),
  outboundUrl: z.url().optional(),
});
const ProfileAttributesSchema = z.strictObject({
  handle: z.string().optional(),
  biography: z.string().optional(),
  verified: z.boolean().optional(),
  pronouns: z.array(z.string()).optional(),
  followerCount: nonNegativeInteger.optional(),
  followingCount: nonNegativeInteger.optional(),
  postCount: nonNegativeInteger.optional(),
  totalLikeCount: nonNegativeInteger.optional(),
  karma: nonNegativeInteger.optional(),
});
const TimedMediaAttributesSchema = z.strictObject({
  ...trendFields,
  durationSeconds: nonNegativeInteger.optional(),
  viewCount: nonNegativeInteger.optional(),
  publishedAtDisplay: z.string().optional(),
});
const FeedAttributesSchema = z.strictObject({
  feedType: z.string().optional(),
  autocompleteType: z.enum(['web', 'shopping', 'videos', 'news', 'images', 'places', 'travel']).optional(),
  fileType: z.string().optional(),
  query: z.string().optional(),
  description: z.string().optional(),
  language: z.string().optional(),
  country: z.string().regex(/^[A-Z]{2}$/).optional(),
  timeframe: z.enum(['any', '1h', '1d', '7d', '30d']).optional(),
  usage: z.enum(['all', 'commercial', 'modify', 'commercial-and-modify']).optional(),
  orientation: z.enum(['any', 'landscape', 'portrait', 'square']).optional(),
  videoPlatform: z.enum(['any', 'youtube']).optional(),
  videoSort: z.enum(['relevance', 'date']).optional(),
  xSignalSort: z.enum(['views', 'likes', 'replies', 'reposts']).optional(),
  socialSearchSort: z.enum(['viral', 'now']).optional(),
  trendMode: z.enum(['rising', 'popular', 'latest']).optional(),
  trendWindow: z.enum(['1h', '24h', '7d']).optional(),
  videoCreator: z.string().optional(),
  financeMoverList: z.enum(['gainers', 'losers', 'active']).optional(),
  site: z.string().optional(),
  placeType: z.enum(['any', 'house', 'street', 'locality', 'city', 'county', 'state', 'country', 'other']).optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  resultCount: nonNegativeInteger.optional(),
  attribution: z.string().optional(),
  flightTrip: z.enum(['one-way', 'round-trip']).optional(),
  flightOrigin: z.string().optional(),
  flightDestination: z.string().optional(),
  flightDepartureDate: z.string().optional(),
  flightReturnDate: z.string().optional(),
  flightAdults: positiveInteger.optional(),
  flightCurrency: z.string().regex(/^[A-Z]{3}$/).optional(),
  flightResultType: z.enum(['itinerary', 'date-price']).optional(),
  hotelCheckIn: z.string().optional(),
  hotelCheckOut: z.string().optional(),
  hotelAdults: positiveInteger.optional(),
  hotelCurrency: z.string().regex(/^[A-Z]{3}$/).optional(),
  programmingLanguage: z.string().optional(),
  modelType: z.enum(['model', 'dataset', 'space']).optional(),
  modelSort: z.enum(['trending', 'downloads', 'likes', 'newest']).optional(),
  ecosystem: z.string().optional(),
  severity: z.enum(['any', 'unknown', 'low', 'medium', 'high', 'critical']).optional(),
  identifier: z.string().optional(),
});

const commonShape = {
  source: z.enum(extractionSources),
  id: nullableText,
  url: z.url(),
  title: nullableText,
  author: nullableText,
  publishedAt: nullableDate,
  content: z.string(),
  media: z.array(MediaSchema),
};

const { content: _content, ...publicJsonCommonShape } = commonShape;

const documentShape = { ...commonShape, type: z.literal('document'), attributes: DocumentAttributesSchema };
const articleShape = { ...commonShape, type: z.literal('article'), attributes: ArticleAttributesSchema };
const productShape = { ...commonShape, type: z.literal('product'), attributes: ProductAttributesSchema };
const postShape = { ...commonShape, type: z.literal('post'), attributes: PostAttributesSchema };
const videoShape = { ...commonShape, type: z.literal('video'), attributes: TimedMediaAttributesSchema };
const audioShape = { ...commonShape, type: z.literal('audio'), attributes: TimedMediaAttributesSchema };

let entitySchema: z.ZodType;
const nestedEntitySchema = z.lazy(() => entitySchema);
const profileShape = {
  ...commonShape,
  type: z.literal('profile'),
  attributes: ProfileAttributesSchema,
  items: z.array(nestedEntitySchema),
};
const feedShape = {
  ...commonShape,
  type: z.literal('feed'),
  attributes: FeedAttributesSchema,
  items: z.array(nestedEntitySchema),
};

entitySchema = z.discriminatedUnion('type', [
  z.strictObject(documentShape),
  z.strictObject(articleShape),
  z.strictObject(productShape),
  z.strictObject(postShape),
  z.strictObject(profileShape),
  z.strictObject(videoShape),
  z.strictObject(audioShape),
  z.strictObject(feedShape),
]);

export const ExtractionEntitySchema = entitySchema;

const versioned = <Shape extends z.ZodRawShape>(shape: Shape) => z.strictObject({
  schemaVersion: z.literal(1),
  ...shape,
});

export const ExtractionResponseSchema = z.discriminatedUnion('type', [
  versioned(documentShape),
  versioned(articleShape),
  versioned(productShape),
  versioned(postShape),
  versioned(profileShape),
  versioned(videoShape),
  versioned(audioShape),
  versioned(feedShape),
]);

const publicJsonDocumentShape = { ...publicJsonCommonShape, type: z.literal('document'), attributes: DocumentAttributesSchema };
const publicJsonArticleShape = { ...publicJsonCommonShape, type: z.literal('article'), attributes: ArticleAttributesSchema };
const publicJsonProductShape = { ...publicJsonCommonShape, type: z.literal('product'), attributes: ProductAttributesSchema };
const publicJsonPostShape = { ...publicJsonCommonShape, type: z.literal('post'), attributes: PostAttributesSchema };
const publicJsonVideoShape = { ...publicJsonCommonShape, type: z.literal('video'), attributes: TimedMediaAttributesSchema };
const publicJsonAudioShape = { ...publicJsonCommonShape, type: z.literal('audio'), attributes: TimedMediaAttributesSchema };

let publicJsonEntitySchema: z.ZodType;
const nestedPublicJsonEntitySchema = z.lazy(() => publicJsonEntitySchema);
const publicJsonProfileShape = {
  ...publicJsonCommonShape,
  type: z.literal('profile'),
  attributes: ProfileAttributesSchema,
  items: z.array(nestedPublicJsonEntitySchema),
};
const publicJsonFeedShape = {
  ...publicJsonCommonShape,
  type: z.literal('feed'),
  attributes: FeedAttributesSchema,
  items: z.array(nestedPublicJsonEntitySchema),
};

publicJsonEntitySchema = z.discriminatedUnion('type', [
  z.strictObject(publicJsonDocumentShape),
  z.strictObject(publicJsonArticleShape),
  z.strictObject(publicJsonProductShape),
  z.strictObject(publicJsonPostShape),
  z.strictObject(publicJsonProfileShape),
  z.strictObject(publicJsonVideoShape),
  z.strictObject(publicJsonAudioShape),
  z.strictObject(publicJsonFeedShape),
]);

/** The serialized JSON contract intentionally omits readable body content. */
export const PublicJsonExtractionEntitySchema = publicJsonEntitySchema;

export const PublicJsonExtractionResponseSchema = z.discriminatedUnion('type', [
  versioned(publicJsonDocumentShape),
  versioned(publicJsonArticleShape),
  versioned(publicJsonProductShape),
  versioned(publicJsonPostShape),
  versioned(publicJsonProfileShape),
  versioned(publicJsonVideoShape),
  versioned(publicJsonAudioShape),
  versioned(publicJsonFeedShape),
]);

/**
 * Public `/extract?format=json` responses keep readable Markdown for singular
 * entities. Collection-shaped profiles and feeds stay fully structured and
 * omit Markdown from both the root object and every nested item.
 */
export const PublicExtractJsonExtractionResponseSchema = z.discriminatedUnion('type', [
  versioned(documentShape),
  versioned(articleShape),
  versioned(productShape),
  versioned(postShape),
  versioned(publicJsonProfileShape),
  versioned(videoShape),
  versioned(audioShape),
  versioned(publicJsonFeedShape),
]);

export function extractionJsonSchema(): Record<string, unknown> {
  return {
    $id: 'https://webstractor.com/schemas/extraction-v1.json',
    ...z.toJSONSchema(PublicExtractJsonExtractionResponseSchema, {
      target: 'draft-2020-12',
      cycles: 'ref',
      reused: 'ref',
    }),
  };
}

/** JSON Schema for discovery, search, and finance responses that omit bodies. */
export function contentFreeExtractionJsonSchema(): Record<string, unknown> {
  return z.toJSONSchema(PublicJsonExtractionResponseSchema, {
    target: 'draft-2020-12',
    cycles: 'ref',
    reused: 'ref',
  });
}
