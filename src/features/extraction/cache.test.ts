import { describe, expect, it } from 'vitest';
import {
  apiCacheKey,
  cacheTtlForResponse,
  canonicalResultResponse,
  canonicalRouteRequest,
  extractionRouteJsonResult,
  publicResultRepresentation,
  readCanonicalResult,
} from './cache';
import type { PublicExtractionResult } from '@webstractor/core';
import { internalRequestForCanonical } from './public-api-route';

const article: PublicExtractionResult = {
  schemaVersion: 1,
  type: 'article',
  source: 'web',
  id: null,
  url: 'https://example.com/article',
  title: 'Example article',
  author: null,
  publishedAt: null,
  content: '# Example article\n\nReadable body.',
  media: [],
  attributes: {},
};

describe('apiCacheKey', () => {
  it('versions internal cache keys without changing the public request', () => {
    const request = new Request('https://extractor.test/api/extract?url=https%3A%2F%2Fexample.com&format=json');
    const key = apiCacheKey(request);

    expect(new URL(key.url).searchParams.get('__webstractor_cache')).toBe('2026-08-structured-collections-v26');
    expect(new URL(request.url).searchParams.has('__webstractor_cache')).toBe(false);
  });

  it('shares one canonical cache key across JSON and Markdown for every GET API', () => {
    const requests = [
      '/api/extract?url=https%3A%2F%2Fexample.com',
      '/api/search?q=clean+web+data',
      '/api/social/search?q=clean+web+data',
      '/api/social/trends',
      '/api/intelligence/lane?source=bluesky',
      '/api/github/trends',
      '/api/models',
      '/api/security/advisories',
      '/api/autocomplete?q=clean+web',
      '/api/news?q=AI',
      '/api/images?q=coral',
      '/api/videos?q=workers',
      '/api/flights?origin=BER&destination=JFK&departure=2026-10-15',
      '/api/flights/autocomplete?q=Berlin',
      '/api/hotels?q=New+York&checkIn=2026-10-01&checkOut=2026-10-03',
      '/api/places?q=Berlin',
      '/api/finance?symbol=AAPL',
      '/api/finance/search?q=Apple',
      '/api/finance/movers?list=gainers',
    ];
    for (const path of requests) {
      const separator = path.includes('?') ? '&' : '?';
      const json = apiCacheKey(new Request(`https://extractor.test${path}${separator}format=json`));
      const markdown = apiCacheKey(new Request(`https://extractor.test${path}${separator}format=markdown`));
      expect(markdown.url, path).toBe(json.url);
      expect(new URL(json.url).searchParams.has('format'), path).toBe(false);
    }
  });

  it('shares the exact cache key across versioned and legacy HTTP URLs', () => {
    const versioned = internalRequestForCanonical(
      new Request('https://api.webstractor.com/v1/search?q=clean+web+data&format=json'),
      '/api/search',
    );
    const legacy = new Request('https://webstractor.com/api/search?q=clean+web+data&format=json');
    expect(apiCacheKey(versioned).url).toBe(apiCacheKey(legacy).url);
  });

  it('renders both public representations from one validated canonical entity', async () => {
    const stored = canonicalResultResponse(article, 3_600);
    await expect(readCanonicalResult(stored.clone())).resolves.toEqual(article);

    const extractionJson = publicResultRepresentation(article, '/api/extract', 'json');
    expect(JSON.parse(extractionJson.text)).toMatchObject({ content: article.content });
    const searchJson = publicResultRepresentation(article, '/api/search', 'json');
    expect(JSON.parse(searchJson.text)).not.toHaveProperty('content');
    const canonicalSearchJson = publicResultRepresentation(
      { ...article, url: 'https://webstractor.com/api/search?q=example&format=json' },
      '/api/search',
      'json',
    );
    expect(JSON.parse(canonicalSearchJson.text).url).toBe('https://api.webstractor.com/v1/search?q=example&format=json');
    expect(publicResultRepresentation(article, '/api/search', 'markdown')).toMatchObject({
      text: article.content,
      contentType: 'text/markdown; charset=utf-8',
    });

    const internal = canonicalRouteRequest(new Request('https://extractor.test/api/search?q=test&format=markdown'));
    expect(new URL(internal.url).searchParams.get('format')).toBe('json');
    expect(internal.headers.get('X-Webstractor-Canonical-Result')).toBe('1');
  });

  it('omits Markdown content from extraction collection JSON', () => {
    const { schemaVersion: _schemaVersion, ...nestedArticle } = article;
    const feed: PublicExtractionResult = {
      ...article,
      type: 'feed',
      content: '# Results\n\nReadable combined result list.',
      attributes: { feedType: 'listing' },
      items: [nestedArticle],
    };

    const payload = JSON.parse(publicResultRepresentation(feed, '/api/extract', 'json').text);
    expect(payload).not.toHaveProperty('content');
    expect(payload.items[0]).not.toHaveProperty('content');
    expect(publicResultRepresentation(feed, '/api/extract', 'markdown').text).toBe(feed.content);

    const publicRequest = new Request('https://extractor.test/api/extract?url=https://example.com/feed');
    expect(extractionRouteJsonResult(publicRequest, feed)).not.toHaveProperty('content');
    expect(extractionRouteJsonResult(canonicalRouteRequest(publicRequest), feed)).toEqual(feed);
  });

  it('never caches error responses even when they accidentally carry a TTL', () => {
    const blocked = new Response(JSON.stringify({ error: { code: 'source_blocked' } }), {
      status: 502,
      headers: { 'X-Webstractor-Cache-TTL': '2592000' },
    });
    const success = new Response('{}', {
      status: 200,
      headers: { 'X-Webstractor-Cache-TTL': '3600' },
    });

    expect(cacheTtlForResponse(blocked)).toBeNull();
    expect(cacheTtlForResponse(success)).toBe(3600);
    expect(cacheTtlForResponse(new Response('{}', { status: 200 }))).toBeNull();
  });

  it('shares canonical search keys across omitted defaults and whitespace', () => {
    const concise = apiCacheKey(new Request('https://extractor.test/api/search?q=clean+web+data'));
    const explicit = apiCacheKey(new Request('https://extractor.test/api/search?q=%20clean%20%20web%0Adata%20&format=json&limit=10'));

    expect(concise.url).toBe(explicit.url);
    expect(new URL(concise.url).searchParams.get('__webstractor_cache')).toBe('2026-08-direct-safe-search-v17');
    const siteRestricted = apiCacheKey(new Request('https://extractor.test/api/search?q=clean+web+data&site=%20LinkedIn.com.%20&unknown=1'));
    expect(new URL(siteRestricted.url).searchParams.get('site')).toBe('linkedin.com');
    expect(new URL(siteRestricted.url).searchParams.has('unknown')).toBe(false);
    expect(siteRestricted.url).not.toBe(concise.url);
    expect(apiCacheKey(new Request('https://extractor.test/api/search?q=clean+web+data&site=')).url).not.toBe(concise.url);
    const pdfOnly = apiCacheKey(new Request('https://extractor.test/api/search?q=clean+web+data&filetype=pdf'));
    expect(new URL(pdfOnly.url).searchParams.get('filetype')).toBe('pdf');
    expect(pdfOnly.url).not.toBe(concise.url);
  });

  it('canonicalizes and independently versions news search keys', () => {
    const concise = apiCacheKey(new Request('https://extractor.test/api/news?q=AI+infrastructure'));
    const explicit = apiCacheKey(new Request('https://extractor.test/api/news?q=%20AI%20%20infrastructure%20&format=json&limit=10'));

    expect(concise.url).toBe(explicit.url);
    expect(new URL(concise.url).searchParams.get('__webstractor_cache')).toBe('2026-08-hashed-id-v4');
  });

  it('canonicalizes social discovery controls with independent cache versions', () => {
    const search = apiCacheKey(new Request('https://extractor.test/api/social/search?q=%20open%20%20source%20&limit=5&language=en-us&country=us&format=json&ignored=1'));
    const concise = apiCacheKey(new Request('https://extractor.test/api/social/search?q=open+source'));
    expect(search.url).toBe(concise.url);
    expect(new URL(search.url).searchParams.get('__webstractor_cache')).toBe('2026-08-trend-discovery-v5');
    expect(new URL(search.url).searchParams.get('mode')).toBe('rising');
    expect(new URL(search.url).searchParams.get('window')).toBe('24h');
    expect(new URL(search.url).searchParams.has('ignored')).toBe(false);
    const now = apiCacheKey(new Request('https://extractor.test/api/social/search?q=open+source&sort=now'));
    expect(now.url).not.toBe(concise.url);
    expect(new URL(now.url).searchParams.get('mode')).toBe('latest');
    const popularWeek = apiCacheKey(new Request('https://extractor.test/api/social/search?q=open+source&mode=popular&window=7d'));
    expect(popularWeek.url).not.toBe(concise.url);

    const trends = apiCacheKey(new Request('https://extractor.test/api/social/trends?limit=5&format=markdown&ignored=1'));
    const defaultTrends = apiCacheKey(new Request('https://extractor.test/api/social/trends'));
    expect(trends.url).toBe(defaultTrends.url);
    expect(new URL(trends.url).searchParams.get('__webstractor_cache')).toBe('2026-08-trend-discovery-v6');
    expect(new URL(trends.url).searchParams.get('xSort')).toBe('views');
    const likedTrends = apiCacheKey(new Request('https://extractor.test/api/social/trends?xSort=likes'));
    expect(likedTrends.url).not.toBe(defaultTrends.url);
    expect(new URL(likedTrends.url).searchParams.get('xSort')).toBe('likes');
    expect(apiCacheKey(new Request('https://extractor.test/api/social/trends?xSort=%20LIKES%20')).url).toBe(likedTrends.url);

    const overview = apiCacheKey(new Request('https://extractor.test/api/intelligence/overview?limit=5&format=markdown&ignored=1'));
    const defaultOverview = apiCacheKey(new Request('https://extractor.test/api/intelligence/overview'));
    expect(overview.url).toBe(defaultOverview.url);
    expect(new URL(overview.url).searchParams.get('__webstractor_cache')).toBe('2026-08-trend-discovery-v6');
    const replyOverview = apiCacheKey(new Request('https://extractor.test/api/intelligence/overview?xSort=replies'));
    expect(replyOverview.url).not.toBe(defaultOverview.url);
    expect(new URL(replyOverview.url).searchParams.get('xSort')).toBe('replies');
    expect(apiCacheKey(new Request('https://extractor.test/api/intelligence/overview?xSort=%20REPLIES%20')).url).toBe(replyOverview.url);
  });

  it('canonicalizes GitHub trend controls with an independent cache version', () => {
    const concise = apiCacheKey(new Request('https://extractor.test/api/github/trends'));
    const explicit = apiCacheKey(new Request('https://extractor.test/api/github/trends?timeframe=1d&limit=10&format=markdown&ignored=1'));
    expect(concise.url).toBe(explicit.url);
    expect(new URL(concise.url).searchParams.get('__webstractor_cache')).toBe('2026-08-github-trends-v1');

    const language = apiCacheKey(new Request('https://extractor.test/api/github/trends?timeframe=7d&programmingLanguage=%20TypeScript%20&limit=5'));
    expect(new URL(language.url).searchParams.get('timeframe')).toBe('7d');
    expect(new URL(language.url).searchParams.get('programmingLanguage')).toBe('typescript');
    expect(language.url).not.toBe(concise.url);
  });

  it('keeps homepage lane cache entries independent by source-native controls', () => {
    const bluesky = apiCacheKey(new Request('https://extractor.test/api/intelligence/lane?source=%20BLUESKY%20&sort=trending&limit=5&format=markdown&ignored=1'));
    const blueskyDefault = apiCacheKey(new Request('https://extractor.test/api/intelligence/lane?source=bluesky'));
    expect(bluesky.url).toBe(blueskyDefault.url);
    expect(new URL(bluesky.url).searchParams.get('__webstractor_cache')).toBe('2026-08-trend-discovery-v3');
    expect(new URL(bluesky.url).searchParams.has('ignored')).toBe(false);

    const mostPosts = apiCacheKey(new Request('https://extractor.test/api/intelligence/lane?source=bluesky&sort=posts'));
    const redditHot = apiCacheKey(new Request('https://extractor.test/api/intelligence/lane?source=reddit'));
    expect(mostPosts.url).not.toBe(bluesky.url);
    expect(redditHot.url).not.toBe(bluesky.url);
    const risingHour = apiCacheKey(new Request('https://extractor.test/api/intelligence/lane?source=reddit&mode=rising&window=1h'));
    const latestWeek = apiCacheKey(new Request('https://extractor.test/api/intelligence/lane?source=reddit&mode=latest&window=7d'));
    expect(risingHour.url).not.toBe(latestWeek.url);

    const security = apiCacheKey(new Request('https://extractor.test/api/intelligence/lane?source=security-advisories&severity=moderate&timeframe=1d'));
    const securityUrl = new URL(security.url);
    expect(securityUrl.searchParams.get('severity')).toBe('medium');
    expect(securityUrl.searchParams.get('timeframe')).toBe('1d');
  });

  it('canonicalizes model and advisory intelligence controls', () => {
    const model = apiCacheKey(new Request('https://extractor.test/api/models?q=%20text%20%20generation%20&type=model&sort=trending&limit=10&format=markdown&ignored=1'));
    const conciseModel = apiCacheKey(new Request('https://extractor.test/api/models?q=text+generation'));
    expect(model.url).toBe(conciseModel.url);
    expect(new URL(model.url).searchParams.get('__webstractor_cache')).toBe('2026-08-model-search-v1');
    expect(new URL(model.url).searchParams.has('ignored')).toBe(false);

    const advisory = apiCacheKey(new Request('https://extractor.test/api/security/advisories?ecosystem=ANY&severity=moderate&timeframe=7d&limit=20&format=markdown'));
    const advisoryUrl = new URL(advisory.url);
    expect(advisoryUrl.searchParams.get('severity')).toBe('medium');
    expect(advisoryUrl.searchParams.get('__webstractor_cache')).toBe('2026-08-security-advisories-v1');
  });

  it('canonicalizes and independently versions autocomplete keys', () => {
    const concise = apiCacheKey(new Request('https://extractor.test/api/autocomplete?q=cloudflare'));
    const explicit = apiCacheKey(new Request('https://extractor.test/api/autocomplete?q=%20cloudflare%20&format=json&limit=10&language=en-US&country=us&ignored=1'));

    expect(concise.url).toBe(explicit.url);
    expect(new URL(concise.url).searchParams.get('__webstractor_cache')).toBe('2026-08-autocomplete-v3');
    expect(new URL(concise.url).searchParams.get('type')).toBe('web');
    expect(new URL(explicit.url).searchParams.has('ignored')).toBe(false);
    const german = apiCacheKey(new Request('https://extractor.test/api/autocomplete?q=cloudflare&language=de-DE&country=DE'));
    expect(german.url).not.toBe(concise.url);
    const shopping = apiCacheKey(new Request('https://extractor.test/api/autocomplete?q=iphone&type=shopping'));
    const maps = apiCacheKey(new Request('https://extractor.test/api/autocomplete?q=iphone&type=maps'));
    const places = apiCacheKey(new Request('https://extractor.test/api/autocomplete?q=iphone&type=places'));
    expect(shopping.url).not.toBe(concise.url);
    expect(maps.url).toBe(places.url);
  });

  it('canonicalizes and independently versions X user search keys', () => {
    const concise = apiCacheKey(new Request('https://extractor.test/api/x/users?q=cloudflare'));
    const explicit = apiCacheKey(new Request('https://extractor.test/api/x/users?q=%20cloudflare%20&format=markdown&limit=10&ignored=1'));
    expect(concise.url).toBe(explicit.url);
    expect(new URL(concise.url).searchParams.get('__webstractor_cache')).toBe('2026-08-x-user-search-v2');
  });

  it('canonicalizes image, video, and place searches with their own defaults', () => {
    const imageConcise = apiCacheKey(new Request('https://extractor.test/api/images?q=coral+reef'));
    const imageExplicit = apiCacheKey(new Request('https://extractor.test/api/images?q=%20coral%20%20reef%20&format=json&limit=10'));
    expect(imageConcise.url).toBe(imageExplicit.url);
    expect(new URL(imageConcise.url).searchParams.get('__webstractor_cache')).toBe('2026-08-hashed-id-v3');

    const videoConcise = apiCacheKey(new Request('https://extractor.test/api/videos?q=cloudflare+workers'));
    const videoExplicit = apiCacheKey(new Request('https://extractor.test/api/videos?q=%20cloudflare%20%20workers%20&format=json&limit=10&language=en-US&country=us&platform=any&sort=relevance&junk=1'));
    expect(videoConcise.url).toBe(videoExplicit.url);
    expect(new URL(videoConcise.url).searchParams.get('__webstractor_cache')).toBe('2026-08-hashed-id-v8');
    expect(new URL(videoExplicit.url).searchParams.has('junk')).toBe(false);
    const youtubeVideo = apiCacheKey(new Request('https://extractor.test/api/videos?q=cloudflare+workers&platform=youtube'));
    expect(youtubeVideo.url).not.toBe(videoConcise.url);
    const latestVideo = apiCacheKey(new Request('https://extractor.test/api/videos?q=cloudflare+workers&sort=date'));
    expect(latestVideo.url).not.toBe(videoConcise.url);
    const creatorVideo = apiCacheKey(new Request('https://extractor.test/api/videos?q=cloudflare+workers&creator=%20Cloudflare%20%20Developers%20'));
    expect(new URL(creatorVideo.url).searchParams.get('creator')).toBe('Cloudflare Developers');
    expect(creatorVideo.url).not.toBe(videoConcise.url);
    expect(apiCacheKey(new Request('https://extractor.test/api/videos?q=cloudflare+workers&creator=%20%20')).url).not.toBe(videoConcise.url);

    const placeConcise = apiCacheKey(new Request('https://extractor.test/api/places?q=Brandenburg+Gate'));
    const placeExplicit = apiCacheKey(new Request('https://extractor.test/api/places?q=%20Brandenburg%20%20Gate%20&format=json&limit=5'));
    expect(placeConcise.url).toBe(placeExplicit.url);
    expect(new URL(placeConcise.url).searchParams.get('__webstractor_cache')).toBe('2026-08-hashed-id-v16');

    const mapConcise = apiCacheKey(new Request('https://extractor.test/api/maps?q=coffee+Berlin'));
    const mapExplicit = apiCacheKey(new Request('https://extractor.test/api/maps?q=%20coffee%20%20Berlin%20&format=json&limit=5&language=en&type=any&ignored=1'));
    expect(mapConcise.url).toBe(mapExplicit.url);
    expect(new URL(mapConcise.url).pathname).toBe('/api/places');
    expect(new URL(mapConcise.url).searchParams.get('__webstractor_cache')).toBe('2026-08-hashed-id-v16');
    expect(new URL(mapExplicit.url).searchParams.has('ignored')).toBe(false);

    const canonicalMapQuery = apiCacheKey(new Request('https://extractor.test/api/places?q=coffee+Berlin'));
    expect(mapConcise.url).toBe(canonicalMapQuery.url);

    const flightConcise = apiCacheKey(new Request('https://extractor.test/api/flights?origin=BER&destination=JFK&departure=2026-10-15'));
    const flightExplicit = apiCacheKey(new Request('https://extractor.test/api/flights?origin=%20BER%20&destination=JFK&departure=2026-10-15&limit=20&adults=1&language=en-US&country=us&currency=usd&format=json&ignored=1'));
    expect(flightConcise.url).toBe(flightExplicit.url);
    expect(new URL(flightConcise.url).searchParams.get('__webstractor_cache')).toBe('2026-08-public-flights-v3');
    const returnFlight = apiCacheKey(new Request('https://extractor.test/api/flights?origin=BER&destination=JFK&departure=2026-10-15&return=2026-10-22'));
    expect(returnFlight.url).not.toBe(flightConcise.url);
    const flightAutocomplete = apiCacheKey(new Request('https://extractor.test/api/flights/autocomplete?q=%20Berlin%20&language=en-US&country=us'));
    expect(new URL(flightAutocomplete.url).searchParams.get('q')).toBe('Berlin');
    expect(new URL(flightAutocomplete.url).searchParams.get('__webstractor_cache')).toBe('2026-08-public-flights-v3');

    const hotelConcise = apiCacheKey(new Request('https://extractor.test/api/hotels?q=New+York&checkIn=2026-10-01&checkOut=2026-10-03'));
    const hotelExplicit = apiCacheKey(new Request('https://extractor.test/api/hotels?q=%20New%20York%20&checkIn=2026-10-01&checkOut=2026-10-03&limit=10&adults=2&language=en-US&country=us&currency=usd&format=json&ignored=1'));
    expect(hotelConcise.url).toBe(hotelExplicit.url);
    expect(new URL(hotelConcise.url).searchParams.get('__webstractor_cache')).toBe('2026-08-hotel-search-v2');
  });

  it('removes unknown parameters while preserving effective controls', () => {
    const concise = apiCacheKey(new Request('https://extractor.test/api/search?q=cloudflare&language=de-de&country=de'));
    const noisy = apiCacheKey(new Request('https://extractor.test/api/search?unknown=1&q=cloudflare&country=DE&language=de-DE&tracking=x'));
    const otherLocale = apiCacheKey(new Request('https://extractor.test/api/search?q=cloudflare&language=en-US&country=US'));

    expect(concise.url).toBe(noisy.url);
    expect(concise.url).not.toBe(otherLocale.url);
    expect(new URL(noisy.url).searchParams.has('unknown')).toBe(false);
  });

  it('canonicalizes focus, filters, coordinates, and finance defaults', () => {
    const focused = apiCacheKey(new Request('https://extractor.test/api/extract?url=https://example.com&focus=%20pricing%20&junk=1'));
    expect(new URL(focused.url).searchParams.get('focus')).toBe('pricing');
    expect(new URL(focused.url).searchParams.has('junk')).toBe(false);

    const imageDefault = apiCacheKey(new Request('https://extractor.test/api/images?q=reef'));
    const imageExplicit = apiCacheKey(new Request('https://extractor.test/api/images?q=reef&usage=all&orientation=any&format=json&limit=10'));
    expect(imageDefault.url).toBe(imageExplicit.url);

    const place = apiCacheKey(new Request('https://extractor.test/api/places?q=Berlin&lat=52.5200&lon=13.4050'));
    expect(new URL(place.url).searchParams.get('lat')).toBe('52.52');

    const financeDefault = apiCacheKey(new Request('https://extractor.test/api/finance?symbol=aapl'));
    const financeExplicit = apiCacheKey(new Request('https://extractor.test/api/finance?symbol=AAPL&timeframe=1mo&format=json&unused=1'));
    expect(financeDefault.url).toBe(financeExplicit.url);
    expect(new URL(financeDefault.url).searchParams.get('__webstractor_cache')).toBe('2026-08-content-free-json-v3');

    const financeEur = apiCacheKey(new Request('https://extractor.test/api/finance?symbol=aapl&quote=eur&unknown=1'));
    const financeEurExplicit = apiCacheKey(new Request('https://extractor.test/api/finance?symbol=AAPL&quote=EUR&timeframe=1mo&format=json'));
    expect(financeEur.url).toBe(financeEurExplicit.url);
    expect(financeEur.url).not.toBe(financeDefault.url);
    expect(new URL(financeEur.url).searchParams.has('unknown')).toBe(false);

    const stocksDefault = apiCacheKey(new Request('https://extractor.test/api/finance/search?q=Apple'));
    const stocksExplicit = apiCacheKey(new Request('https://extractor.test/api/finance/search?q=%20Apple%20&limit=10&instrument=equity&format=json&junk=1'));
    expect(stocksDefault.url).toBe(stocksExplicit.url);
    expect(new URL(stocksDefault.url).searchParams.get('__webstractor_cache')).toBe('2026-08-hashed-id-v3');
    const crypto = apiCacheKey(new Request('https://extractor.test/api/finance/search?q=Apple&instrument=crypto'));
    expect(crypto.url).not.toBe(stocksDefault.url);
  });
});
