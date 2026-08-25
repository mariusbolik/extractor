import { handle } from '@astrojs/cloudflare/handler';
import {
  apiCacheKey,
  cacheTtlForResponse,
  canonicalRouteRequest,
  parseScreenshotOptions,
  readScreenshotR2,
  renderCanonicalResponse,
  screenshotCacheKey,
  screenshotErrorResponse,
  screenshotR2Key,
  screenshotResponseForEdgeStorage,
  writeScreenshotR2,
  type OutputFormat,
} from './features/extraction';
import {
  CANONICAL_PUBLIC_API_PATHS,
  canonicalApiUrlForInternal,
  internalApiPathForCanonical,
  internalRequestForCanonical,
  isInternalPublicApiPath,
  isPublicApiHost,
  PUBLIC_API_ORIGIN,
} from './features/extraction/public-api-route';
import { getSiteMarkdown } from './features/discovery/site-markdown';
import { canonicalPageRedirectUrl } from './features/discovery/canonical-page';
import { mcpHandler } from './features/mcp/server';
import { DODOPAYMENTS_ENVIRONMENT, getSecret } from 'astro:env/server';
import { AccountCredits, AnonymousQuota } from './features/billing/durable-objects';
import {
  finishRequestMeter,
  MeteringError,
  meteringErrorResponse,
  reserveRequestMeter,
} from './features/billing/metering';
import { sendUsageAlert } from './features/billing/email';
import { validateHankoSession } from './features/billing/hanko';
import { maybeTriggerAutoTopUp } from './features/billing/auto-top-up';
import { dodoEnvironment } from './features/billing/dodo';
import { authenticateServiceRequest } from './features/billing/service-auth';

export { AccountCredits, AnonymousQuota };

const DISCOVERY_LINKS = [
  '<https://webstractor.com/sitemap.xml>; rel="sitemap"; type="application/xml"',
  '<https://webstractor.com/llms.txt>; rel="describedby"; type="text/markdown"',
  '<https://webstractor.com/.well-known/api-catalog>; rel="api-catalog"; type="application/linkset+json"',
  '<https://webstractor.com/openapi.json>; rel="service-desc"; type="application/vnd.oai.openapi+json"',
  '<https://webstractor.com/schemas/extraction-v1.json>; rel="describedby"; type="application/schema+json"',
  '<https://webstractor.com/.well-known/mcp/server-card.json>; rel="describedby"; type="application/json"',
].join(', ');

const NOINDEX_PATHS = new Set(['/legal/', '/privacy/', '/terms/', '/login/', '/dashboard/']);

function acceptsMarkdown(header: string | null): boolean {
  if (!header) return false;

  return header.split(',').some((entry) => {
    const [mediaType, ...parameters] = entry.trim().split(';');
    const refused = parameters.some((parameter) => /^\s*q=0(?:\.0*)?\s*$/i.test(parameter));
    return mediaType.toLowerCase() === 'text/markdown' && !refused;
  });
}

function addVary(headers: Headers, value: string): void {
  const values = new Set((headers.get('Vary') ?? '').split(',').map((item) => item.trim()).filter(Boolean));
  values.add(value);
  headers.set('Vary', [...values].join(', '));
}

type PublicApiContext = {
  surface: 'canonical' | 'legacy';
  canonicalUrl: URL;
};

function addPublicApiCors(headers: Headers): void {
  headers.set('Access-Control-Allow-Origin', '*');
  headers.set('Access-Control-Expose-Headers', [
    'Content-Disposition', 'Content-Location', 'Deprecation', 'ETag', 'Link', 'X-Webstractor-API-Version', 'X-Webstractor-Cache',
    'X-Webstractor-Credits-Remaining', 'X-Webstractor-Credits-Used', 'X-Webstractor-Free-Remaining',
  ].join(', '));
}

function publicApiResponse(
  response: Response,
  cacheStatus: 'HIT' | 'MISS' | 'BYPASS',
  api: PublicApiContext,
): Response {
  const output = new Response(response.body, response);
  output.headers.delete('X-Webstractor-Cache-TTL');
  output.headers.set('Cache-Control', response.ok && cacheStatus !== 'BYPASS'
    ? 'public, max-age=0, must-revalidate'
    : 'private, no-store');
  const relation = api.surface === 'legacy' ? 'successor-version' : 'canonical';
  output.headers.set('Link', `${DISCOVERY_LINKS}, <${api.canonicalUrl.toString()}>; rel="${relation}"`);
  output.headers.set('Content-Location', api.canonicalUrl.toString());
  output.headers.set('X-Webstractor-API-Version', '1');
  output.headers.set('X-Webstractor-Cache', cacheStatus);
  output.headers.set('X-Extractor-Cache', cacheStatus);
  if (api.surface === 'legacy') output.headers.set('Deprecation', 'true');
  addPublicApiCors(output.headers);
  return output;
}

function apiPreflightResponse(internalPath: string): Response {
  const methods = internalPath === '/api/extract'
    ? 'GET, HEAD, POST, OPTIONS'
    : internalPath === '/api/screenshot'
      ? 'GET, OPTIONS'
      : 'GET, HEAD, OPTIONS';
  const headers = new Headers({
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Allow-Methods': methods,
    'Access-Control-Max-Age': '86400',
    'Cache-Control': 'public, max-age=86400',
    Link: DISCOVERY_LINKS,
    Vary: 'Access-Control-Request-Headers, Access-Control-Request-Method, Origin',
    'X-Content-Type-Options': 'nosniff',
    'X-Webstractor-API-Version': '1',
  });
  addPublicApiCors(headers);
  return new Response(null, { status: 204, headers });
}

function apiCatalogResponse(request: Request): Response {
  const body = JSON.stringify({
    name: 'Webstractor API',
    version: 'v1',
    baseUrl: `${PUBLIC_API_ORIGIN}/v1`,
    documentation: 'https://webstractor.com/docs/',
    openapi: 'https://webstractor.com/openapi.json',
    endpoints: CANONICAL_PUBLIC_API_PATHS.map((path) => `${PUBLIC_API_ORIGIN}${path}`),
  }, null, 2);
  const headers = new Headers({
    'Cache-Control': 'public, max-age=3600',
    'Content-Type': 'application/json; charset=utf-8',
    Link: DISCOVERY_LINKS,
    'X-Content-Type-Options': 'nosniff',
    'X-Webstractor-API-Version': '1',
  });
  addPublicApiCors(headers);
  return new Response(request.method === 'HEAD' ? null : body, { headers });
}

function apiNotFoundResponse(request: Request): Response {
  const headers = new Headers({
    'Cache-Control': 'private, no-store',
    'Content-Type': 'application/json; charset=utf-8',
    Link: DISCOVERY_LINKS,
    'X-Content-Type-Options': 'nosniff',
    'X-Webstractor-API-Version': '1',
  });
  addPublicApiCors(headers);
  const body = JSON.stringify({
    error: { code: 'api_route_not_found', message: `Use the versioned API at ${PUBLIC_API_ORIGIN}/v1/.` },
  });
  return new Response(request.method === 'HEAD' ? null : body, { status: 404, headers });
}

function addMeterHeaders(response: Response, kind: Awaited<ReturnType<typeof finishRequestMeter>>['kind'], remaining: number): Response {
  const output = new Response(response.body, response);
  output.headers.set('Cache-Control', 'private, no-store');
  if (kind === 'paid') {
    output.headers.set('X-Webstractor-Credits-Used', response.ok ? '1' : '0');
    output.headers.set('X-Webstractor-Credits-Remaining', String(remaining));
    output.headers.set('X-Extractor-Credits-Used', response.ok ? '1' : '0');
    output.headers.set('X-Extractor-Credits-Remaining', String(remaining));
  } else if (kind === 'anonymous') {
    output.headers.set('X-Webstractor-Free-Remaining', String(remaining));
    output.headers.set('X-Extractor-Free-Remaining', String(remaining));
  }
  return output;
}

export default {
  async fetch(request, env, context) {
    const incomingUrl = new URL(request.url);
    if (incomingUrl.hostname === 'www.webstractor.com') {
      incomingUrl.hostname = 'webstractor.com';
      return new Response(null, {
        status: 308,
        headers: {
          'Cache-Control': 'public, max-age=86400',
          Location: incomingUrl.toString(),
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }

    let publicApi: PublicApiContext | null = null;
    if (isPublicApiHost(incomingUrl)) {
      if (incomingUrl.pathname === '/') {
        return new Response(null, {
          status: 308,
          headers: {
            'Access-Control-Allow-Origin': '*',
            'Cache-Control': 'public, max-age=86400',
            Location: `${PUBLIC_API_ORIGIN}/v1/`,
            'X-Content-Type-Options': 'nosniff',
          },
        });
      }
      if (incomingUrl.pathname === '/v1' || incomingUrl.pathname === '/v1/') {
        if (request.method === 'GET' || request.method === 'HEAD') return apiCatalogResponse(request);
        if (request.method === 'OPTIONS') return apiPreflightResponse('/api/extract');
        return apiNotFoundResponse(request);
      }
      const internalPath = internalApiPathForCanonical(incomingUrl.pathname);
      if (!internalPath) return apiNotFoundResponse(request);
      if (request.method === 'OPTIONS') return apiPreflightResponse(internalPath);
      request = internalRequestForCanonical(request, internalPath) as typeof request;
      publicApi = { surface: 'canonical', canonicalUrl: canonicalApiUrlForInternal(request.url)! };
    } else if (isInternalPublicApiPath(incomingUrl.pathname)) {
      const canonicalUrl = canonicalApiUrlForInternal(incomingUrl);
      if (canonicalUrl) publicApi = { surface: 'legacy', canonicalUrl };
    }

    const url = new URL(request.url);
    const canonicalPageUrl = canonicalPageRedirectUrl(request);
    if (canonicalPageUrl) {
      return new Response(null, {
        status: 308,
        headers: {
          'Cache-Control': 'public, max-age=86400',
          Link: DISCOVERY_LINKS,
          Location: canonicalPageUrl.toString(),
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }
    const markdown = getSiteMarkdown(url.pathname);

    if (url.pathname === '/mcp') {
      const serviceAuth = await authenticateServiceRequest(request, getSecret('LLMBASE_SERVICE_TOKEN'));
      if (serviceAuth.kind === 'invalid') return serviceAuth.response;
      const mcpRequest = serviceAuth.kind === 'service'
        ? new Request(request, {
            headers: (() => {
              const headers = new Headers(request.headers);
              headers.set('cf-connecting-ip', serviceAuth.limiterKey);
              return headers;
            })(),
          })
        : request;
      const response = await mcpHandler(mcpRequest, env, context);
      const decorated = new Response(response.body, response);
      decorated.headers.set('Cache-Control', 'private, no-store');
      decorated.headers.set('Link', DISCOVERY_LINKS);
      return decorated;
    }

    if ((request.method === 'GET' || request.method === 'HEAD') && markdown && acceptsMarkdown(request.headers.get('Accept'))) {
      return new Response(request.method === 'HEAD' ? null : markdown, {
        headers: {
          'Cache-Control': 'no-store',
          'Content-Language': 'en',
          'Content-Type': 'text/markdown; charset=utf-8',
          Link: DISCOVERY_LINKS,
          Vary: 'Accept',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }

    const isScreenshotGet = request.method === 'GET' && url.pathname === '/api/screenshot';
    if (isScreenshotGet) {
      const api = publicApi ?? {
        surface: 'legacy' as const,
        canonicalUrl: canonicalApiUrlForInternal(url)!,
      };
      const serviceAuth = await authenticateServiceRequest(
        request,
        getSecret('LLMBASE_SERVICE_TOKEN'),
      );
      if (serviceAuth.kind === 'invalid') return publicApiResponse(serviceAuth.response, 'MISS', api);

      const apiRequest = serviceAuth.kind === 'service'
        ? new Request(request, {
            headers: (() => {
              const headers = new Headers(request.headers);
              headers.set('cf-connecting-ip', serviceAuth.limiterKey);
              return headers;
            })(),
          })
        : request;

      let screenshotOptions;
      try {
        screenshotOptions = parseScreenshotOptions(new URL(apiRequest.url));
      } catch (error) {
        return publicApiResponse(screenshotErrorResponse(error), 'MISS', api);
      }

      const cache = (caches as CacheStorage & { default: Cache }).default;
      const cacheKey = screenshotCacheKey(apiRequest, screenshotOptions);
      const cached = await cache.match(cacheKey);
      if (cached) return publicApiResponse(cached, 'HIT', api);

      const objectKey = await screenshotR2Key(cacheKey, screenshotOptions.format);
      if (env.SCREENSHOT_CACHE) {
        try {
          const stored = await readScreenshotR2(env.SCREENSHOT_CACHE, objectKey, screenshotOptions);
          if (stored) {
            try {
              await cache.put(cacheKey, screenshotResponseForEdgeStorage(stored.clone()));
            } catch (error) {
              console.error('Screenshot edge-cache warm failed', error);
            }
            return publicApiResponse(stored, 'HIT', api);
          }
        } catch (error) {
          console.error('Screenshot R2 read failed', error);
        }
      }

      let reservation;
      try {
        const useWebsiteSession = serviceAuth.kind === 'public'
          && !apiRequest.headers.has('Authorization')
          && (apiRequest.headers.get('X-Webstractor-Web-Client') === '1'
            || apiRequest.headers.get('X-Extractor-Web-Client') === '1');
        const session = useWebsiteSession ? await validateHankoSession(apiRequest) : null;
        reservation = await reserveRequestMeter(
          apiRequest,
          env,
          getSecret('ANONYMOUS_QUOTA_HMAC_SECRET'),
          session?.userId ?? null,
          serviceAuth.kind === 'service' ? serviceAuth.limiterKey : null,
        );
      } catch (error) {
        if (error instanceof MeteringError) return publicApiResponse(meteringErrorResponse(error), 'MISS', api);
        throw error;
      }

      let response: Response;
      try {
        response = await handle(apiRequest, env, context);
      } catch (error) {
        await finishRequestMeter(reservation, env, false);
        throw error;
      }
      const ttl = cacheTtlForResponse(response);
      const commit = ttl !== null;
      const finish = await finishRequestMeter(reservation, env, commit);

      if (commit && reservation.kind === 'paid') {
        const dodoApiKey = getSecret('DODOPAYMENTS_API_KEY');
        if (dodoApiKey && finish.alertPercent && finish.alertEpoch !== undefined && env.ACCOUNT_EMAIL) {
          context.waitUntil(sendUsageAlert({
            db: env.DB,
            email: env.ACCOUNT_EMAIL,
            dodoApiKey,
            dodoEnvironment: dodoEnvironment(DODOPAYMENTS_ENVIRONMENT),
            userId: reservation.userId,
            percent: finish.alertPercent,
            epoch: finish.alertEpoch,
            remaining: finish.remaining,
          }));
        }
        if (dodoApiKey) {
          context.waitUntil(maybeTriggerAutoTopUp({
            db: env.DB,
            env,
            apiKey: dodoApiKey,
            environment: dodoEnvironment(DODOPAYMENTS_ENVIRONMENT),
            userId: reservation.userId,
            remainingCredits: finish.remaining,
          }).catch((error) => console.error('Automatic credit top-up failed', error)));
        }
      }

      if (ttl !== null) {
        if (env.SCREENSHOT_CACHE) {
          try {
            await writeScreenshotR2(env.SCREENSHOT_CACHE, objectKey, response.clone(), screenshotOptions);
          } catch (error) {
            console.error('Screenshot R2 write failed', error);
          }
        }
        try {
          await cache.put(cacheKey, screenshotResponseForEdgeStorage(response.clone()));
        } catch (error) {
          console.error('Screenshot edge-cache write failed', error);
        }
      }
      return addMeterHeaders(publicApiResponse(response, 'MISS', api), finish.kind, finish.remaining);
    }

    // Public GET APIs use one canonical entity per normalized operation. JSON
    // and Markdown are rendered from that entity, so changing representation
    // never repeats upstream extraction or search work.
    const isCacheablePublicGet = request.method === 'GET'
      && ['/api/extract', '/api/search', '/api/social/search', '/api/social/trends', '/api/intelligence/overview', '/api/intelligence/lane', '/api/github/trends', '/api/models', '/api/security/advisories', '/api/autocomplete', '/api/x/users', '/api/news', '/api/images', '/api/videos', '/api/places', '/api/maps', '/api/flights', '/api/flights/autocomplete', '/api/hotels', '/api/finance', '/api/finance/search', '/api/finance/movers'].includes(url.pathname);
    const isPdfUpload = request.method === 'POST' && url.pathname === '/api/extract';
    if (isCacheablePublicGet || isPdfUpload) {
      const api = publicApi ?? (url.pathname === '/api/intelligence/lane'
        ? { surface: 'canonical' as const, canonicalUrl: new URL(url) }
        : {
            surface: 'legacy' as const,
            canonicalUrl: canonicalApiUrlForInternal(url)!,
          });
      // A service marker makes authentication mandatory even when the result
      // is already cached, preventing a stale/bad deployment secret from
      // appearing healthy because an anonymous caller warmed the same URL.
      const serviceAuth = await authenticateServiceRequest(
        request,
        getSecret('LLMBASE_SERVICE_TOKEN'),
      );
      if (serviceAuth.kind === 'invalid') return publicApiResponse(serviceAuth.response, isPdfUpload ? 'BYPASS' : 'MISS', api);

      // Route-level rate limiters normally key on the connecting IP. Replace it
      // only for authenticated service traffic so different LLMBase accounts
      // retain independent limits without exposing their raw account ids.
      const apiRequest = serviceAuth.kind === 'service'
        ? new Request(request, {
            headers: (() => {
              const headers = new Headers(request.headers);
              headers.set('cf-connecting-ip', serviceAuth.limiterKey);
              return headers;
            })(),
          })
        : request;
      const cache = (caches as CacheStorage & { default: Cache }).default;
      const formatValue = url.searchParams.get('format') ?? 'json';
      const outputFormat: OutputFormat | null = formatValue === 'json' || formatValue === 'markdown'
        ? formatValue
        : null;
      // Invalid representations must reach route validation instead of
      // accidentally matching the canonical entry for a valid request.
      const cacheKey = isCacheablePublicGet && outputFormat ? apiCacheKey(apiRequest) : null;
      if (cacheKey) {
        const cached = await cache.match(cacheKey);
        if (cached) {
          const rendered = await renderCanonicalResponse(cached, url.pathname, outputFormat!);
          return publicApiResponse(rendered, 'HIT', api);
        }
      }

      let reservation;
      try {
        // Same-origin website tools send the HttpOnly Hanko cookie. Validate
        // it at the Worker boundary so their uncached requests use the account
        // allowance without exposing an API key to browser JavaScript.
        const useWebsiteSession = serviceAuth.kind === 'public'
          && !apiRequest.headers.has('Authorization')
          && (apiRequest.headers.get('X-Webstractor-Web-Client') === '1'
            || apiRequest.headers.get('X-Extractor-Web-Client') === '1');
        const session = useWebsiteSession ? await validateHankoSession(apiRequest) : null;
        reservation = await reserveRequestMeter(
          apiRequest,
          env,
          getSecret('ANONYMOUS_QUOTA_HMAC_SECRET'),
          session?.userId ?? null,
          serviceAuth.kind === 'service' ? serviceAuth.limiterKey : null,
        );
      } catch (error) {
        if (error instanceof MeteringError) return publicApiResponse(meteringErrorResponse(error), isPdfUpload ? 'BYPASS' : 'MISS', api);
        throw error;
      }

      let response: Response;
      try {
        response = await handle(cacheKey ? canonicalRouteRequest(apiRequest) : apiRequest, env, context);
      } catch (error) {
        await finishRequestMeter(reservation, env, false);
        throw error;
      }
      const ttl = cacheTtlForResponse(response);
      const commit = ttl !== null || (isPdfUpload && response.ok);
      const finish = await finishRequestMeter(reservation, env, commit);
      if (commit && reservation.kind === 'paid') {
        const dodoApiKey = getSecret('DODOPAYMENTS_API_KEY');
        if (dodoApiKey && finish.alertPercent && finish.alertEpoch !== undefined && env.ACCOUNT_EMAIL) {
          context.waitUntil(sendUsageAlert({
            db: env.DB,
            email: env.ACCOUNT_EMAIL,
            dodoApiKey,
            dodoEnvironment: dodoEnvironment(DODOPAYMENTS_ENVIRONMENT),
            userId: reservation.userId,
            percent: finish.alertPercent,
            epoch: finish.alertEpoch,
            remaining: finish.remaining,
          }));
        }
        if (dodoApiKey) {
          context.waitUntil(maybeTriggerAutoTopUp({
            db: env.DB,
            env,
            apiKey: dodoApiKey,
            environment: dodoEnvironment(DODOPAYMENTS_ENVIRONMENT),
            userId: reservation.userId,
            remainingCredits: finish.remaining,
          }).catch((error) => console.error('Automatic credit top-up failed', error)));
        }
      }
      if (ttl !== null && cacheKey) {
        const rendered = await renderCanonicalResponse(response.clone(), url.pathname, outputFormat!);
        const stored = new Response(response.clone().body, response);
        stored.headers.set('Cache-Control', `public, max-age=${ttl}`);
        stored.headers.delete('Authorization');
        stored.headers.delete('X-Webstractor-Credits-Used');
        stored.headers.delete('X-Webstractor-Credits-Remaining');
        stored.headers.delete('X-Webstractor-Free-Remaining');
        stored.headers.delete('X-Extractor-Credits-Used');
        stored.headers.delete('X-Extractor-Credits-Remaining');
        stored.headers.delete('X-Extractor-Free-Remaining');
        // Complete the write before replying so a subsequent caller asking
        // for the other representation is guaranteed to observe the HIT.
        await cache.put(cacheKey, stored);
        return addMeterHeaders(publicApiResponse(rendered, 'MISS', api), finish.kind, finish.remaining);
      }
      return addMeterHeaders(publicApiResponse(response, isPdfUpload ? 'BYPASS' : 'MISS', api), finish.kind, finish.remaining);
    }

    const response = await handle(request, env, context);
    const decorated = new Response(response.body, response);
    decorated.headers.set('Link', DISCOVERY_LINKS);
    decorated.headers.delete('CDN-Cache-Control');
    decorated.headers.delete('Cloudflare-CDN-Cache-Control');
    if (url.pathname.startsWith('/api/')) {
      decorated.headers.set('Cache-Control', 'private, no-store');
    } else {
      // Website HTML, agent-readable representations, and static assets must
      // always be fetched from the current deployment by both browsers and
      // intermediaries. API result reuse remains isolated in caches.default.
      decorated.headers.set('Cache-Control', 'no-store');
    }
    // Legal pages remain directly available to people through the footer but
    // are intentionally excluded from search indexes and public discovery.
    if (NOINDEX_PATHS.has(url.pathname)) {
      // Never let an unlocked response enter a shared cache or the browser's
      // page cache; access is evaluated independently on every navigation.
      decorated.headers.set('Cache-Control', 'private, no-store');
      decorated.headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
    }
    if (markdown) addVary(decorated.headers, 'Accept');
    return decorated;
  },
} satisfies ExportedHandler<Env>;
