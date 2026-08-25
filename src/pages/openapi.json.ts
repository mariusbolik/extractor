import type { APIRoute } from 'astro';
import { contentFreeExtractionJsonSchema, extractionJsonSchema } from '@webstractor/core';

export const prerender = true;

const errorSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['error'],
  properties: {
    error: {
      type: 'object',
      additionalProperties: false,
      required: ['code', 'message'],
      properties: {
        code: { type: 'string' },
        message: { type: 'string' },
      },
    },
  },
};

export const GET: APIRoute = () => {
  const document = {
    openapi: '3.1.0',
    info: {
      title: 'Webstractor API',
      version: '1.14.0',
      description: 'Discover public web, social, repository, model, vulnerability, travel, place, and market signals; extract supported webpages and feeds into clean Markdown or normalized JSON; and capture bounded screenshots of public pages.',
      license: { name: 'Proprietary' },
    },
    servers: [{ url: 'https://api.webstractor.com/v1' }],
    externalDocs: {
      description: 'Agent-readable documentation',
      url: 'https://webstractor.com/llms-full.txt',
    },
    paths: {
      '/extract': {
        get: {
          operationId: 'extractUrl',
          summary: 'Extract a public URL',
          description: 'Returns a schema-versioned entity as JSON by default. Singular entities include readable Markdown in content; feed and profile collections omit content from the root and nested items. format=markdown returns the readable body or combined collection. Both representations share one canonical cache entry and are subject to per-client rate limits only on a miss.',
          parameters: [
            {
              name: 'url',
              in: 'query',
              required: true,
              description: 'Absolute public HTTP or HTTPS URL to extract.',
              schema: { type: 'string', format: 'uri', maxLength: 2048 },
              example: 'https://example.com/article',
            },
            {
              name: 'format',
              in: 'query',
              required: false,
              description: 'Response representation.',
              schema: { type: 'string', enum: ['json', 'markdown'], default: 'json' },
            },
            {
              name: 'focus', in: 'query', required: false,
              description: 'Optional topic used to select a relevant section on generic webpages.',
              schema: { type: 'string', minLength: 1, maxLength: 80 },
            },
          ],
          responses: {
            200: {
              description: 'Extraction completed.',
              headers: {
                'Cache-Control': { schema: { type: 'string' } },
                'X-Webstractor-Cache': {
                  description: 'Whether the versioned Worker cache served the response.',
                  schema: { type: 'string', enum: ['HIT', 'MISS'] },
                },
              },
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/ExtractionResponse' } },
                'text/markdown': { schema: { type: 'string' } },
              },
            },
            400: { description: 'Missing or invalid query parameter.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            404: { description: 'The public source was not found or is unavailable.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            413: { description: 'Extracted content exceeds 2 MB.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            415: { description: 'The source content type is unsupported.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            422: { description: 'The public URL could not be extracted.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            429: {
              description: 'The anonymous daily allowance or a per-client rate limit was exceeded.',
              headers: { 'Retry-After': { schema: { type: 'integer' } } },
              content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
            },
            500: { description: 'The extracted result failed internal response validation.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            502: { description: 'The upstream source failed.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            504: { description: 'The upstream source timed out.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
          },
        },
        post: {
          operationId: 'extractUploadedPdf',
          summary: 'Extract an uploaded PDF',
          description: 'Parses one PDF of up to 5 MB and 100 pages in memory. Uploads are never stored or edge-cached. JSON returns schema-v1 metadata plus extracted Markdown in content; format=markdown returns the extracted text alone.',
          parameters: [
            {
              name: 'format', in: 'query', required: false,
              description: 'Response representation. A multipart format field is also accepted when the query parameter is omitted.',
              schema: { type: 'string', enum: ['json', 'markdown'], default: 'json' },
            },
            {
              name: 'filename', in: 'query', required: false,
              description: 'Optional display filename for a raw application/pdf body.',
              schema: { type: 'string', maxLength: 240 },
            },
          ],
          requestBody: {
            required: true,
            content: {
              'multipart/form-data': {
                schema: {
                  type: 'object',
                  required: ['file'],
                  properties: {
                    file: { type: 'string', format: 'binary' },
                    format: { type: 'string', enum: ['json', 'markdown'] },
                  },
                },
              },
              'application/pdf': { schema: { type: 'string', format: 'binary' } },
            },
          },
          responses: {
            200: {
              description: 'PDF extraction completed.',
              headers: {
                'Cache-Control': { schema: { type: 'string', const: 'private, no-store' } },
                'X-Webstractor-Cache': { schema: { type: 'string', const: 'BYPASS' } },
              },
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/ExtractionResponse' } },
                'text/markdown': { schema: { type: 'string' } },
              },
            },
            400: { description: 'Missing or invalid upload.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            413: { description: 'The PDF exceeds the byte, page, or extracted-text limit.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            415: { description: 'The upload is not a PDF.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            422: { description: 'The PDF is invalid, encrypted, image-only, or otherwise has no extractable text.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            429: { description: 'The anonymous daily allowance or a per-client rate limit was exceeded.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            504: { description: 'PDF parsing exceeded the time limit.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
          },
        },
      },
      '/screenshot': {
        get: {
          operationId: 'captureWebsiteScreenshot',
          summary: 'Capture a public website screenshot',
          description: 'Returns a deterministic, unauthenticated screenshot as raw WebP or PNG image data. Successful captures are cached for up to 30 days. Identical cache hits are free; a successful uncached capture uses one anonymous allowance operation or account credit.',
          parameters: [
            {
              name: 'url', in: 'query', required: true,
              description: 'Absolute public HTTP or HTTPS URL to capture.',
              schema: { type: 'string', format: 'uri', maxLength: 2048 },
              example: 'https://example.com/',
            },
            {
              name: 'width', in: 'query', required: false,
              description: 'Viewport width in CSS pixels.',
              schema: { type: 'integer', minimum: 320, maximum: 1920, default: 1440 },
            },
            {
              name: 'height', in: 'query', required: false,
              description: 'Viewport height in CSS pixels.',
              schema: { type: 'integer', minimum: 240, maximum: 1080, default: 900 },
            },
            {
              name: 'fullPage', in: 'query', required: false,
              description: 'Capture the complete vertical page, up to 10,000 pixels, instead of only the viewport.',
              schema: { type: 'boolean', default: false },
            },
            {
              name: 'format', in: 'query', required: false,
              description: 'Image encoding. WebP uses a fixed quality of 82.',
              schema: { type: 'string', enum: ['webp', 'png'], default: 'webp' },
            },
          ],
          responses: {
            200: {
              description: 'Screenshot completed.',
              headers: {
                'Cache-Control': { schema: { type: 'string' } },
                ETag: { description: 'Stable digest for the returned image bytes.', schema: { type: 'string' } },
                'X-Webstractor-Cache': {
                  description: 'Whether a Webstractor cache served the image.',
                  schema: { type: 'string', enum: ['HIT', 'MISS'] },
                },
              },
              content: {
                'image/webp': { schema: { type: 'string', format: 'binary' } },
                'image/png': { schema: { type: 'string', format: 'binary' } },
              },
            },
            400: { description: 'Missing, invalid, or unsafe parameter.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            404: { description: 'The public source was not found.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            413: { description: 'The full page or encoded screenshot exceeds its limit.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            422: { description: 'The page loaded but could not be captured.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            429: {
              description: 'The anonymous daily allowance or a per-client rate limit was exceeded.',
              headers: { 'Retry-After': { schema: { type: 'integer' } } },
              content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
            },
            502: { description: 'The public source failed or denied access.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            503: { description: 'Screenshot capacity is temporarily unavailable.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            504: { description: 'The public source did not finish loading in time.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
          },
        },
      },
      '/search': {
        get: {
          operationId: 'searchWeb',
          summary: 'Search the public web',
          description: 'Returns up to ten ordered search results as a schema-versioned feed or raw Markdown. Successful results are cached for one hour and subject to the standard per-client rate limit.',
          parameters: [
            {
              name: 'q',
              in: 'query',
              required: true,
              description: 'Public web search query.',
              schema: { type: 'string', minLength: 1, maxLength: 200 },
              example: 'Cloudflare Workers documentation',
            },
            {
              name: 'limit',
              in: 'query',
              required: false,
              description: 'Maximum number of ordered results.',
              schema: { type: 'integer', minimum: 1, maximum: 10, default: 10 },
            },
            {
              name: 'format',
              in: 'query',
              required: false,
              description: 'Response representation.',
              schema: { type: 'string', enum: ['json', 'markdown'], default: 'json' },
            },
            { name: 'language', in: 'query', required: false, description: 'Canonical BCP 47 search language.', schema: { type: 'string', default: 'en-US' } },
            { name: 'country', in: 'query', required: false, description: 'Two-letter ISO search country.', schema: { type: 'string', pattern: '^[A-Za-z]{2}$', default: 'US' } },
            { name: 'site', in: 'query', required: false, description: 'Restrict results to this hostname and its subdomains.', schema: { type: 'string', maxLength: 253, pattern: '^(?:[A-Za-z0-9-]+\\.)+[A-Za-z0-9-]+$' }, example: 'linkedin.com' },
            { name: 'filetype', in: 'query', required: false, description: 'Restrict results to direct PDF document URLs.', schema: { type: 'string', enum: ['any', 'pdf'], default: 'any' } },
          ],
          responses: {
            200: {
              description: 'Search completed.',
              headers: {
                'Cache-Control': { schema: { type: 'string' } },
                'X-Webstractor-Cache': {
                  description: 'Whether the versioned Worker cache served the response.',
                  schema: { type: 'string', enum: ['HIT', 'MISS'] },
                },
              },
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/ContentFreeExtractionResponse' } },
                'text/markdown': { schema: { type: 'string' } },
              },
            },
            400: { description: 'Missing or invalid query parameter.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            429: {
              description: 'The anonymous daily allowance or a per-client rate limit was exceeded.',
              headers: { 'Retry-After': { schema: { type: 'integer' } } },
              content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
            },
            500: { description: 'The search result failed internal response validation.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            502: { description: 'The search index failed or returned an unexpected response.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            504: { description: 'The search index timed out.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
          },
        },
      },
      '/social/search': {
        get: {
          operationId: 'searchSocialSignals',
          summary: 'Search public social conversation by topic',
          description: 'Returns bounded public social results from X, Bluesky, Reddit, Quora, Google News, Hacker News, YouTube, DEV, and Stack Overflow, grouped by platform as a schema-versioned feed or raw Markdown. One global mode and observation window apply to every available platform while metrics remain source-native. A platform with no usable public response is omitted. Successful results are cached for one hour.',
          parameters: [
            { name: 'q', in: 'query', required: true, description: 'Public social topic query.', schema: { type: 'string', minLength: 1, maxLength: 200 }, example: 'open source AI' },
            { name: 'limit', in: 'query', required: false, description: 'Maximum ordered results per available platform.', schema: { type: 'integer', minimum: 1, maximum: 10, default: 5 } },
            { name: 'mode', in: 'query', required: false, description: 'Apply one discovery mode to every available platform.', schema: { type: 'string', enum: ['rising', 'popular', 'latest'], default: 'rising' } },
            { name: 'window', in: 'query', required: false, description: 'Observation window for every available platform.', schema: { type: 'string', enum: ['1h', '24h', '7d'], default: '24h' } },
            { name: 'language', in: 'query', required: false, description: 'Canonical BCP 47 search language.', schema: { type: 'string', default: 'en-US' } },
            { name: 'country', in: 'query', required: false, description: 'Two-letter ISO search country.', schema: { type: 'string', pattern: '^[A-Za-z]{2}$', default: 'US' } },
            { name: 'format', in: 'query', required: false, description: 'Response representation.', schema: { type: 'string', enum: ['json', 'markdown'], default: 'json' } },
          ],
          responses: {
            200: {
              description: 'Social topic search completed.',
              headers: {
                'Cache-Control': { schema: { type: 'string' } },
                'X-Webstractor-Cache': { description: 'Whether the versioned Worker cache served the response.', schema: { type: 'string', enum: ['HIT', 'MISS'] } },
              },
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/ContentFreeExtractionResponse' } },
                'text/markdown': { schema: { type: 'string' } },
              },
            },
            400: { description: 'Missing or invalid query parameter.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            429: { description: 'The anonymous daily allowance or per-client rate limit was exceeded.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            502: { description: 'No public social platforms produced a usable response.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            504: { description: 'Public social sources did not respond in time.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
          },
        },
      },
      '/social/trends': {
        get: {
          operationId: 'getSocialTrends',
          summary: 'Read current public social signals',
          description: 'Returns bounded current public items from X, Bluesky, Reddit, Hacker News, GitHub, DEV, Substack, and Stack Overflow as a schema-versioned feed or raw Markdown. Rising uses measured change when an observation baseline exists and otherwise reports the source-native order used while one is collected. Popular favors source-native engagement and Latest favors recency. Corroboration can identify matching sources but never creates a synthetic cross-platform score. Successful results are cached for one hour.',
          parameters: [
            { name: 'limit', in: 'query', required: false, description: 'Maximum current items per available platform.', schema: { type: 'integer', minimum: 1, maximum: 10, default: 5 } },
            { name: 'mode', in: 'query', required: false, description: 'Apply one discovery mode to every available platform.', schema: { type: 'string', enum: ['rising', 'popular', 'latest'], default: 'rising' } },
            { name: 'window', in: 'query', required: false, description: 'Observation window for every available platform.', schema: { type: 'string', enum: ['1h', '24h', '7d'], default: '24h' } },
            { name: 'format', in: 'query', required: false, description: 'Response representation.', schema: { type: 'string', enum: ['json', 'markdown'], default: 'json' } },
          ],
          responses: {
            200: {
              description: 'Current public social signals completed.',
              headers: {
                'Cache-Control': { schema: { type: 'string' } },
                'X-Webstractor-Cache': { description: 'Whether the versioned Worker cache served the response.', schema: { type: 'string', enum: ['HIT', 'MISS'] } },
              },
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/ContentFreeExtractionResponse' } },
                'text/markdown': { schema: { type: 'string' } },
              },
            },
            400: { description: 'Invalid query parameter.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            429: { description: 'The anonymous daily allowance or per-client rate limit was exceeded.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            502: { description: 'No public platforms produced usable current items.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            504: { description: 'Public social sources did not respond in time.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
          },
        },
      },
      '/github/trends': {
        get: {
          operationId: 'discoverGitHubTrends',
          summary: 'Discover trending GitHub repositories',
          description: 'Returns current public repository momentum as a schema-versioned feed or raw Markdown. Results are ranked within the selected window, may be restricted to one programming language, and are cached for one hour.',
          parameters: [
            { name: 'timeframe', in: 'query', required: false, description: 'Repository momentum window.', schema: { type: 'string', enum: ['1d', '7d', '30d'], default: '1d' } },
            { name: 'programmingLanguage', in: 'query', required: false, description: 'Optional programming-language name such as TypeScript, Python, or C++.', schema: { type: 'string', minLength: 1, maxLength: 50, pattern: '^[A-Za-z0-9 ._+#-]+$' } },
            { name: 'limit', in: 'query', required: false, description: 'Maximum number of ranked repositories.', schema: { type: 'integer', minimum: 1, maximum: 25, default: 10 } },
            { name: 'format', in: 'query', required: false, description: 'Response representation.', schema: { type: 'string', enum: ['json', 'markdown'], default: 'json' } },
          ],
          responses: {
            200: {
              description: 'Repository trend discovery completed.',
              headers: {
                'Cache-Control': { schema: { type: 'string' } },
                'X-Webstractor-Cache': { description: 'Whether the versioned Worker cache served the response.', schema: { type: 'string', enum: ['HIT', 'MISS'] } },
              },
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/ContentFreeExtractionResponse' } },
                'text/markdown': { schema: { type: 'string' } },
              },
            },
            400: { description: 'Invalid timeframe, programming language, limit, or format.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            429: { description: 'The anonymous daily allowance or per-client rate limit was exceeded.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            502: { description: 'No usable current repository trend data was available.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            504: { description: 'The public source did not respond in time.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
          },
        },
      },
      '/intelligence/overview': {
        get: {
          operationId: 'getIntelligenceOverview',
          summary: 'Read the current public intelligence overview',
          description: 'Returns available source-separated conversation, model momentum, and reviewed advisory feeds in stable order. The global trend mode and observation window apply to the conversation child feed. Successful responses are cached for one hour.',
          parameters: [
            { name: 'limit', in: 'query', required: false, description: 'Maximum entries retained in each child feed.', schema: { type: 'integer', minimum: 1, maximum: 5, default: 5 } },
            { name: 'mode', in: 'query', required: false, description: 'Conversation discovery mode.', schema: { type: 'string', enum: ['rising', 'popular', 'latest'], default: 'rising' } },
            { name: 'window', in: 'query', required: false, description: 'Conversation observation window.', schema: { type: 'string', enum: ['1h', '24h', '7d'], default: '24h' } },
            { name: 'format', in: 'query', required: false, description: 'Response representation.', schema: { type: 'string', enum: ['json', 'markdown'], default: 'json' } },
          ],
          responses: {
            200: { description: 'Overview discovery completed; temporarily unavailable child feeds may be omitted.', headers: { 'X-Webstractor-Cache': { schema: { type: 'string', enum: ['HIT', 'MISS'] } } }, content: { 'application/json': { schema: { $ref: '#/components/schemas/ContentFreeExtractionResponse' } }, 'text/markdown': { schema: { type: 'string' } } } },
            400: { description: 'Invalid limit, mode, window, or format.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            429: { description: 'The anonymous daily allowance or per-client rate limit was exceeded.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            502: { description: 'No current public intelligence group was available.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
          },
        },
      },
      '/models': {
        get: {
          operationId: 'discoverModels',
          summary: 'Discover public models, datasets, and hosted apps',
          description: 'Returns one selected public catalog ranking as a schema-versioned feed or raw Markdown. Successful results are cached for one hour.',
          parameters: [
            { name: 'q', in: 'query', required: false, description: 'Optional topic, task, model family, or organization query.', schema: { type: 'string', minLength: 1, maxLength: 200 } },
            { name: 'type', in: 'query', required: false, description: 'Catalog entity type.', schema: { type: 'string', enum: ['model', 'dataset', 'space'], default: 'model' } },
            { name: 'sort', in: 'query', required: false, description: 'Catalog ranking.', schema: { type: 'string', enum: ['trending', 'downloads', 'likes', 'newest'], default: 'trending' } },
            { name: 'limit', in: 'query', required: false, description: 'Maximum number of catalog entries.', schema: { type: 'integer', minimum: 1, maximum: 20, default: 10 } },
            { name: 'format', in: 'query', required: false, description: 'Response representation.', schema: { type: 'string', enum: ['json', 'markdown'], default: 'json' } },
          ],
          responses: {
            200: { description: 'Model discovery completed.', headers: { 'X-Webstractor-Cache': { schema: { type: 'string', enum: ['HIT', 'MISS'] } } }, content: { 'application/json': { schema: { $ref: '#/components/schemas/ContentFreeExtractionResponse' } }, 'text/markdown': { schema: { type: 'string' } } } },
            400: { description: 'Invalid query, type, sort, limit, or format.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            404: { description: 'No matching public catalog entries were found.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            429: { description: 'The anonymous daily allowance or per-client rate limit was exceeded.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            502: { description: 'The public model catalog is temporarily unavailable.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
          },
        },
      },
      '/security/advisories': {
        get: {
          operationId: 'discoverSecurityAdvisories',
          summary: 'Discover reviewed public security advisories',
          description: 'Returns reviewed, non-withdrawn software security advisories with affected-package and vulnerability metadata. Successful results are cached for one hour.',
          parameters: [
            { name: 'identifier', in: 'query', required: false, description: 'One complete CVE or GHSA identifier.', schema: { type: 'string', pattern: '^(?:CVE-\\d{4}-\\d{4,}|GHSA-[A-Za-z0-9]{4}-[A-Za-z0-9]{4}-[A-Za-z0-9]{4})$' } },
            { name: 'ecosystem', in: 'query', required: false, description: 'Package ecosystem.', schema: { type: 'string', enum: ['any', 'actions', 'composer', 'erlang', 'go', 'maven', 'npm', 'nuget', 'other', 'pip', 'pub', 'rubygems', 'rust', 'swift'], default: 'any' } },
            { name: 'severity', in: 'query', required: false, description: 'Advisory severity.', schema: { type: 'string', enum: ['any', 'unknown', 'low', 'medium', 'high', 'critical'], default: 'any' } },
            { name: 'timeframe', in: 'query', required: false, description: 'Publication window.', schema: { type: 'string', enum: ['any', '1d', '7d', '30d'], default: '7d' } },
            { name: 'limit', in: 'query', required: false, description: 'Maximum number of advisories.', schema: { type: 'integer', minimum: 1, maximum: 50, default: 20 } },
            { name: 'format', in: 'query', required: false, description: 'Response representation.', schema: { type: 'string', enum: ['json', 'markdown'], default: 'json' } },
          ],
          responses: {
            200: { description: 'Security advisory discovery completed.', headers: { 'X-Webstractor-Cache': { schema: { type: 'string', enum: ['HIT', 'MISS'] } } }, content: { 'application/json': { schema: { $ref: '#/components/schemas/ContentFreeExtractionResponse' } }, 'text/markdown': { schema: { type: 'string' } } } },
            400: { description: 'Invalid identifier, ecosystem, severity, timeframe, limit, or format.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            404: { description: 'No matching reviewed advisories were found.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            429: { description: 'The anonymous daily allowance or per-client rate limit was exceeded.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            502: { description: 'Security advisory data is temporarily unavailable.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
          },
        },
      },
      '/autocomplete': {
        get: {
          operationId: 'autocompleteSearch',
          summary: 'Complete a partial search query',
          description: 'Returns up to ten ordered query suggestions as a schema-versioned feed or raw Markdown. Each suggestion links to the matching Webstractor search contract for the requested type. Successful responses are cached for one hour.',
          parameters: [
            {
              name: 'q',
              in: 'query',
              required: true,
              description: 'Partial public search query.',
              schema: { type: 'string', minLength: 1, maxLength: 200 },
              example: 'cloudflare wor',
            },
            {
              name: 'limit',
              in: 'query',
              required: false,
              description: 'Maximum number of ordered suggestions.',
              schema: { type: 'integer', minimum: 1, maximum: 10, default: 10 },
            },
            {
              name: 'type',
              in: 'query',
              required: false,
              description: 'Suggestion vertical. maps is accepted as an alias of places. travel returns airport, city, and station matches.',
              schema: { type: 'string', enum: ['web', 'shopping', 'videos', 'news', 'images', 'places', 'maps', 'travel'], default: 'web' },
            },
            {
              name: 'format',
              in: 'query',
              required: false,
              description: 'Response representation.',
              schema: { type: 'string', enum: ['json', 'markdown'], default: 'json' },
            },
            { name: 'language', in: 'query', required: false, description: 'Canonical BCP 47 suggestion language.', schema: { type: 'string', default: 'en-US' } },
            { name: 'country', in: 'query', required: false, description: 'Two-letter ISO suggestion country.', schema: { type: 'string', pattern: '^[A-Za-z]{2}$', default: 'US' } },
          ],
          responses: {
            200: {
              description: 'Autocomplete completed.',
              headers: {
                'Cache-Control': { schema: { type: 'string' } },
                'X-Webstractor-Cache': {
                  description: 'Whether the versioned Worker cache served the response.',
                  schema: { type: 'string', enum: ['HIT', 'MISS'] },
                },
              },
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/ContentFreeExtractionResponse' } },
                'text/markdown': { schema: { type: 'string' } },
              },
            },
            400: { description: 'Missing or invalid query parameter.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            429: { description: 'The anonymous daily allowance or a per-client rate limit was exceeded.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            500: { description: 'The autocomplete result failed schema validation.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            502: { description: 'Autocomplete is temporarily unavailable.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            504: { description: 'Autocomplete timed out.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
          },
        },
      },
      '/x/users': {
        get: {
          operationId: 'resolveXProfile',
          summary: 'Resolve an exact public X handle',
          description: 'Returns one exact public X profile inside a schema-versioned feed or as raw Markdown. Lookup is anonymous, browser-free, and cached for one hour.',
          parameters: [
            { name: 'q', in: 'query', required: true, description: 'One exact public X handle, with or without @.', schema: { type: 'string', pattern: '^@?[A-Za-z0-9_]{1,15}$' }, example: '@Cloudflare' },
            { name: 'format', in: 'query', required: false, description: 'Response representation.', schema: { type: 'string', enum: ['json', 'markdown'], default: 'json' } },
          ],
          responses: {
            200: {
              description: 'Exact X profile lookup completed.',
              headers: {
                'Cache-Control': { schema: { type: 'string' } },
                'X-Webstractor-Cache': { description: 'Whether the versioned Worker cache served the response.', schema: { type: 'string', enum: ['HIT', 'MISS'] } },
              },
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/ContentFreeExtractionResponse' } },
                'text/markdown': { schema: { type: 'string' } },
              },
            },
            400: { description: 'Missing or invalid query parameter.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            429: { description: 'The anonymous daily allowance or per-client rate limit was exceeded.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            500: { description: 'The result failed response validation.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            502: { description: 'Public X profile lookup is temporarily unavailable.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            504: { description: 'Public X profile lookup timed out.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
          },
        },
      },
      '/news': {
        get: {
          operationId: 'searchNews',
          summary: 'Search current public news',
          description: 'Returns up to 50 current articles as a schema-versioned feed or raw Markdown. Successful results are cached for one hour and subject to the standard per-client rate limit.',
          parameters: [
            {
              name: 'q',
              in: 'query',
              required: true,
              description: 'Public news search query.',
              schema: { type: 'string', minLength: 1, maxLength: 200 },
              example: 'AI infrastructure',
            },
            {
              name: 'limit',
              in: 'query',
              required: false,
              description: 'Maximum number of current article results.',
              schema: { type: 'integer', minimum: 1, maximum: 50, default: 10 },
            },
            {
              name: 'format',
              in: 'query',
              required: false,
              description: 'Response representation.',
              schema: { type: 'string', enum: ['json', 'markdown'], default: 'json' },
            },
            { name: 'language', in: 'query', required: false, description: 'Canonical BCP 47 search language.', schema: { type: 'string', default: 'en-US' } },
            { name: 'country', in: 'query', required: false, description: 'Two-letter ISO search country.', schema: { type: 'string', pattern: '^[A-Za-z]{2}$', default: 'US' } },
            { name: 'timeframe', in: 'query', required: false, description: 'Exclude undated and older articles when a recent range is selected.', schema: { type: 'string', enum: ['any', '1h', '1d', '7d', '30d'], default: 'any' } },
          ],
          responses: {
            200: {
              description: 'News search completed.',
              headers: {
                'Cache-Control': { schema: { type: 'string' } },
                'X-Webstractor-Cache': {
                  description: 'Whether the versioned Worker cache served the response.',
                  schema: { type: 'string', enum: ['HIT', 'MISS'] },
                },
              },
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/ContentFreeExtractionResponse' } },
                'text/markdown': { schema: { type: 'string' } },
              },
            },
            400: { description: 'Missing or invalid query parameter.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            404: { description: 'No public news results were found.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            429: {
              description: 'The anonymous daily allowance or a per-client rate limit was exceeded.',
              headers: { 'Retry-After': { schema: { type: 'integer' } } },
              content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } },
            },
            500: { description: 'The news result failed internal response validation.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            502: { description: 'The public news source failed.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            504: { description: 'The public news source timed out.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
          },
        },
      },
      '/images': {
        get: {
          operationId: 'searchImages',
          summary: 'Search openly licensed public images',
          description: 'Returns up to 20 image results as a schema-versioned feed or raw Markdown. Results include public source links and license metadata when available. Successful responses are cached for one hour.',
          parameters: [
            {
              name: 'q',
              in: 'query',
              required: true,
              description: 'Public image search query.',
              schema: { type: 'string', minLength: 1, maxLength: 200 },
              example: 'coral reef',
            },
            {
              name: 'limit',
              in: 'query',
              required: false,
              description: 'Maximum number of image results.',
              schema: { type: 'integer', minimum: 1, maximum: 20, default: 10 },
            },
            {
              name: 'format',
              in: 'query',
              required: false,
              description: 'Response representation.',
              schema: { type: 'string', enum: ['json', 'markdown'], default: 'json' },
            },
            { name: 'usage', in: 'query', required: false, description: 'Required open-license permissions.', schema: { type: 'string', enum: ['all', 'commercial', 'modify', 'commercial-and-modify'], default: 'all' } },
            { name: 'orientation', in: 'query', required: false, description: 'Required image orientation.', schema: { type: 'string', enum: ['any', 'landscape', 'portrait', 'square'], default: 'any' } },
          ],
          responses: {
            200: {
              description: 'Image search completed.',
              headers: {
                'Cache-Control': { schema: { type: 'string' } },
                'X-Webstractor-Cache': {
                  description: 'Whether the versioned Worker cache served the response.',
                  schema: { type: 'string', enum: ['HIT', 'MISS'] },
                },
              },
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/ContentFreeExtractionResponse' } },
                'text/markdown': { schema: { type: 'string' } },
              },
            },
            400: { description: 'Missing or invalid query parameter.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            429: { description: 'The anonymous daily allowance or a per-client rate limit was exceeded.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            500: { description: 'The image result failed schema validation.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            502: { description: 'Public image search is temporarily unavailable.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            504: { description: 'Public image search timed out.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
          },
        },
      },
      '/videos': {
        get: {
          operationId: 'searchVideos',
          summary: 'Search public videos',
          description: 'Returns up to 20 relevant or newest-first public video results as a schema-versioned feed or raw Markdown. Results include source-page links and available creator, duration, date, description, and thumbnail metadata. Safe search is strict, and successful responses are cached for one hour.',
          parameters: [
            {
              name: 'q',
              in: 'query',
              required: true,
              description: 'Public video search query.',
              schema: { type: 'string', minLength: 1, maxLength: 200 },
              example: 'Cloudflare Workers tutorial',
            },
            {
              name: 'limit',
              in: 'query',
              required: false,
              description: 'Maximum number of ordered video results.',
              schema: { type: 'integer', minimum: 1, maximum: 20, default: 10 },
            },
            {
              name: 'format',
              in: 'query',
              required: false,
              description: 'Response representation.',
              schema: { type: 'string', enum: ['json', 'markdown'], default: 'json' },
            },
            { name: 'language', in: 'query', required: false, description: 'Canonical BCP 47 search language.', schema: { type: 'string', default: 'en-US' } },
            { name: 'country', in: 'query', required: false, description: 'Two-letter ISO search country.', schema: { type: 'string', pattern: '^[A-Za-z]{2}$', default: 'US' } },
            { name: 'platform', in: 'query', required: false, description: 'Search any supported public video source or restrict results to YouTube.', schema: { type: 'string', enum: ['any', 'youtube'], default: 'any' } },
            { name: 'sort', in: 'query', required: false, description: 'Result ordering. Use date when the user asks for the latest or newest video.', schema: { type: 'string', enum: ['relevance', 'date'], default: 'relevance' } },
            { name: 'creator', in: 'query', required: false, description: 'Exact public creator name. Combine with date ordering and limit 1 for the creator’s latest matching upload.', schema: { type: 'string', minLength: 1, maxLength: 80 }, example: 'Taylor Swift' },
          ],
          responses: {
            200: {
              description: 'Video search completed.',
              headers: {
                'Cache-Control': { schema: { type: 'string' } },
                'X-Webstractor-Cache': {
                  description: 'Whether the versioned Worker cache served the response.',
                  schema: { type: 'string', enum: ['HIT', 'MISS'] },
                },
              },
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/ContentFreeExtractionResponse' } },
                'text/markdown': { schema: { type: 'string' } },
              },
            },
            400: { description: 'Missing or invalid query parameter.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            429: { description: 'The anonymous daily allowance or a per-client rate limit was exceeded.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            500: { description: 'The video result failed schema validation.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            502: { description: 'Public video search is temporarily unavailable.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            504: { description: 'Public video search timed out.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
          },
        },
      },
      '/flights/autocomplete': {
        get: {
          operationId: 'autocompleteFlightLocations',
          summary: 'Autocomplete public flight locations',
          description: 'Returns up to ten public airport, city, or station matches as a schema-versioned feed. Successful responses are cached for one hour.',
          parameters: [
            { name: 'q', in: 'query', required: true, description: 'Partial airport, city, station, or IATA-code query.', schema: { type: 'string', minLength: 2, maxLength: 120 }, example: 'Berlin' },
            { name: 'format', in: 'query', required: false, description: 'Response representation.', schema: { type: 'string', enum: ['json', 'markdown'], default: 'json' } },
            { name: 'language', in: 'query', required: false, description: 'Canonical BCP 47 result language.', schema: { type: 'string', default: 'en-US' } },
            { name: 'country', in: 'query', required: false, description: 'Two-letter country code.', schema: { type: 'string', pattern: '^[A-Za-z]{2}$', default: 'US' } },
          ],
          responses: {
            200: { description: 'Flight location autocomplete completed.', headers: { 'Cache-Control': { schema: { type: 'string' } }, 'X-Webstractor-Cache': { description: 'Whether the versioned Worker cache served the response.', schema: { type: 'string', enum: ['HIT', 'MISS'] } } }, content: { 'application/json': { schema: { $ref: '#/components/schemas/ContentFreeExtractionResponse' } }, 'text/markdown': { schema: { type: 'string' } } } },
            400: { description: 'Missing or invalid query parameter.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            429: { description: 'The anonymous daily allowance or standard request limit was exceeded.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            502: { description: 'Flight autocomplete is temporarily unavailable.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
          },
        },
      },
      '/flights': {
        get: {
          operationId: 'searchFlights',
          summary: 'Search public flight options',
          description: 'Returns up to 30 ordered one-way or paired round-trip public flight options as a schema-versioned feed or raw Markdown. `flightResultType=itinerary` includes available local times, stops, carriers, aircraft, and prices. A one-way `date-price` result is a price for the requested date only and intentionally omits itinerary fields. Successful responses are cached for one hour.',
          parameters: [
            { name: 'origin', in: 'query', required: true, description: 'Airport code, city, or location ID.', schema: { type: 'string', minLength: 1, maxLength: 120 }, example: 'BER' },
            { name: 'destination', in: 'query', required: true, description: 'Airport code, city, or location ID.', schema: { type: 'string', minLength: 1, maxLength: 120 }, example: 'JFK' },
            { name: 'departure', in: 'query', required: true, description: 'Departure date.', schema: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, example: '2026-10-15' },
            { name: 'return', in: 'query', required: false, description: 'Return date. Each result then contains outbound and return slices.', schema: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, example: '2026-10-22' },
            { name: 'adults', in: 'query', required: false, description: 'Number of adult travellers.', schema: { type: 'integer', minimum: 1, maximum: 9, default: 1 } },
            { name: 'currency', in: 'query', required: false, description: 'Three-letter ISO display currency.', schema: { type: 'string', pattern: '^[A-Za-z]{3}$', default: 'USD' } },
            { name: 'limit', in: 'query', required: false, description: 'Maximum number of ordered flight options.', schema: { type: 'integer', minimum: 1, maximum: 30, default: 20 } },
            { name: 'format', in: 'query', required: false, description: 'Response representation.', schema: { type: 'string', enum: ['json', 'markdown'], default: 'json' } },
            { name: 'language', in: 'query', required: false, description: 'Canonical BCP 47 result language.', schema: { type: 'string', default: 'en-US' } },
            { name: 'country', in: 'query', required: false, description: 'Two-letter country code.', schema: { type: 'string', pattern: '^[A-Za-z]{2}$', default: 'US' } },
          ],
          responses: {
            200: { description: 'Flight search completed.', headers: { 'Cache-Control': { schema: { type: 'string' } }, 'X-Webstractor-Cache': { description: 'Whether the versioned Worker cache served the response.', schema: { type: 'string', enum: ['HIT', 'MISS'] } } }, content: { 'application/json': { schema: { $ref: '#/components/schemas/ContentFreeExtractionResponse' } }, 'text/markdown': { schema: { type: 'string' } } } },
            400: { description: 'Missing or invalid query parameter.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            404: { description: 'No public flight options or locations matched the request.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            429: { description: 'The anonymous daily allowance or standard request limit was exceeded.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            502: { description: 'Flight search is temporarily unavailable.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
          },
        },
      },
      '/hotels': {
        get: {
          operationId: 'searchHotels',
          summary: 'Search public hotel listings',
          description: 'Returns up to 20 ordered public hotel listings for a destination and stay window as a schema-versioned feed or raw Markdown. Prices use integer currency minor units. Booking links are omitted. Successful responses are cached for one hour.',
          parameters: [
            { name: 'q', in: 'query', required: true, description: 'Destination city, neighborhood, or hotel-area query.', schema: { type: 'string', minLength: 1, maxLength: 200 }, example: 'New York' },
            { name: 'checkIn', in: 'query', required: true, description: 'Check-in date.', schema: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, example: '2026-10-01' },
            { name: 'checkOut', in: 'query', required: true, description: 'Check-out date. Must be after check-in.', schema: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' }, example: '2026-10-03' },
            { name: 'adults', in: 'query', required: false, description: 'Number of adult guests.', schema: { type: 'integer', minimum: 1, maximum: 9, default: 2 } },
            { name: 'currency', in: 'query', required: false, description: 'Three-letter ISO display currency.', schema: { type: 'string', pattern: '^[A-Za-z]{3}$', default: 'USD' } },
            { name: 'limit', in: 'query', required: false, description: 'Maximum number of ordered hotel listings.', schema: { type: 'integer', minimum: 1, maximum: 20, default: 10 } },
            { name: 'format', in: 'query', required: false, description: 'Response representation.', schema: { type: 'string', enum: ['json', 'markdown'], default: 'json' } },
            { name: 'language', in: 'query', required: false, description: 'Canonical BCP 47 result language.', schema: { type: 'string', default: 'en-US' } },
            { name: 'country', in: 'query', required: false, description: 'Two-letter country code.', schema: { type: 'string', pattern: '^[A-Za-z]{2}$', default: 'US' } },
          ],
          responses: {
            200: { description: 'Hotel search completed.', headers: { 'Cache-Control': { schema: { type: 'string' } }, 'X-Webstractor-Cache': { description: 'Whether the versioned Worker cache served the response.', schema: { type: 'string', enum: ['HIT', 'MISS'] } } }, content: { 'application/json': { schema: { $ref: '#/components/schemas/ContentFreeExtractionResponse' } }, 'text/markdown': { schema: { type: 'string' } } } },
            400: { description: 'Missing or invalid query parameter.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            429: { description: 'The anonymous daily allowance or standard request limit was exceeded.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            502: { description: 'Hotel search is temporarily unavailable.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
          },
        },
      },
      '/places': {
        get: {
          operationId: 'searchPlaces',
          summary: 'Resolve named places and addresses',
          description: 'Returns up to ten place results with coordinates and normalized address data as a schema-versioned feed or raw Markdown. Successful responses are cached for one hour.',
          parameters: [
            {
              name: 'q',
              in: 'query',
              required: true,
              description: 'Named public place or address.',
              schema: { type: 'string', minLength: 1, maxLength: 200 },
              example: 'Brandenburg Gate Berlin',
            },
            {
              name: 'limit',
              in: 'query',
              required: false,
              description: 'Maximum number of place results.',
              schema: { type: 'integer', minimum: 1, maximum: 10, default: 5 },
            },
            {
              name: 'format',
              in: 'query',
              required: false,
              description: 'Response representation.',
              schema: { type: 'string', enum: ['json', 'markdown'], default: 'json' },
            },
            { name: 'language', in: 'query', required: false, description: 'Canonical BCP 47 result language.', schema: { type: 'string', default: 'en' } },
            { name: 'country', in: 'query', required: false, description: 'Optional two-letter ISO hard filter.', schema: { type: 'string', pattern: '^[A-Za-z]{2}$' } },
            { name: 'lat', in: 'query', required: false, description: 'Latitude for location bias; must be paired with lon.', schema: { type: 'number', minimum: -90, maximum: 90 } },
            { name: 'lon', in: 'query', required: false, description: 'Longitude for location bias; must be paired with lat.', schema: { type: 'number', minimum: -180, maximum: 180 } },
            { name: 'type', in: 'query', required: false, description: 'Place type filter.', schema: { type: 'string', enum: ['any', 'house', 'street', 'locality', 'city', 'county', 'state', 'country', 'other'], default: 'any' } },
          ],
          responses: {
            200: {
              description: 'Place search completed.',
              headers: {
                'Cache-Control': { schema: { type: 'string' } },
                'X-Webstractor-Cache': {
                  description: 'Whether the versioned Worker cache served the response.',
                  schema: { type: 'string', enum: ['HIT', 'MISS'] },
                },
              },
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/ContentFreeExtractionResponse' } },
                'text/markdown': { schema: { type: 'string' } },
              },
            },
            400: { description: 'Missing or invalid query parameter.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            429: { description: 'The anonymous daily allowance or a per-client rate limit was exceeded.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            500: { description: 'The place result failed schema validation.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            502: { description: 'Public place search is temporarily unavailable.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            504: { description: 'Public place search timed out.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
          },
        },
      },
      '/finance': {
        get: {
          operationId: 'getMarketData',
          summary: 'Get a market snapshot and price history',
          description: 'Returns a market document with an automatically selected interval and at most 512 history points. Values use the native listing currency unless quote requests a three-letter output currency. Successful responses are cached for five minutes.',
          parameters: [
            { name: 'symbol', in: 'query', required: true, description: 'Market symbol such as AAPL, ^GSPC, BTC-USD, or EURUSD=X.', schema: { type: 'string', minLength: 1, maxLength: 32, pattern: '^[A-Za-z0-9.^=-]+$' } },
            { name: 'timeframe', in: 'query', required: false, description: 'History range. The interval is selected automatically.', schema: { type: 'string', enum: ['1d', '5d', '1mo', '3mo', '6mo', '1y', '5y', 'max'], default: '1mo' } },
            { name: 'quote', in: 'query', required: false, description: 'Optional three-letter output currency such as EUR. Converted responses retain the native listing currency and exchange-rate metadata.', schema: { type: 'string', pattern: '^[A-Za-z]{3}$', example: 'EUR' } },
            { name: 'format', in: 'query', required: false, description: 'Response representation.', schema: { type: 'string', enum: ['json', 'markdown'], default: 'json' } },
          ],
          responses: {
            200: {
              description: 'Market data request completed.',
              headers: {
                'Cache-Control': { schema: { type: 'string' } },
                'X-Webstractor-Cache': { description: 'Whether the versioned Worker cache served the response.', schema: { type: 'string', enum: ['HIT', 'MISS'] } },
              },
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/ContentFreeExtractionResponse' } },
                'text/markdown': { schema: { type: 'string' } },
              },
            },
            400: { description: 'Missing or invalid query parameter.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            404: { description: 'The market symbol is unavailable.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            429: { description: 'The anonymous daily allowance or standard request limit was exceeded.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            500: { description: 'The market result failed schema validation.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            502: { description: 'Public market data is temporarily unavailable.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            504: { description: 'Public market data timed out.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
          },
        },
      },
      '/finance/search': {
        get: {
          operationId: 'searchFinanceInstruments',
          summary: 'Search public equity or crypto symbols',
          description: 'Returns up to ten ordered equity or crypto listings as a schema-versioned finance feed without fetching each quote. Successful responses are cached for one hour.',
          parameters: [
            { name: 'q', in: 'query', required: true, description: 'Company or asset name, brand, or partial market symbol.', schema: { type: 'string', minLength: 1, maxLength: 200 }, example: 'Apple' },
            { name: 'limit', in: 'query', required: false, description: 'Maximum number of matching listings.', schema: { type: 'integer', minimum: 1, maximum: 10, default: 10 } },
            { name: 'instrument', in: 'query', required: false, description: 'Instrument family. Equity remains the default for backward compatibility.', schema: { type: 'string', enum: ['equity', 'crypto'], default: 'equity' } },
            { name: 'format', in: 'query', required: false, description: 'Response representation.', schema: { type: 'string', enum: ['json', 'markdown'], default: 'json' } },
          ],
          responses: {
            200: {
              description: 'Finance instrument search completed.',
              headers: {
                'Cache-Control': { schema: { type: 'string' } },
                'X-Webstractor-Cache': { description: 'Whether the versioned Worker cache served the response.', schema: { type: 'string', enum: ['HIT', 'MISS'] } },
              },
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/ContentFreeExtractionResponse' } },
                'text/markdown': { schema: { type: 'string' } },
              },
            },
            400: { description: 'Missing or invalid query parameter.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            429: { description: 'The anonymous daily allowance or standard request limit was exceeded.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            500: { description: 'The finance-search result failed schema validation.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            502: { description: 'Public finance search is temporarily unavailable.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            504: { description: 'Public finance search timed out.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
          },
        },
      },
      '/finance/movers': {
        get: {
          operationId: 'getMarketMovers',
          summary: 'Get daily equity gainers, losers, or most-active stocks',
          description: 'Returns one already-ranked daily equity list without fetching each quote separately. Successful responses are cached for five minutes.',
          parameters: [
            { name: 'list', in: 'query', required: false, description: 'Daily equity list.', schema: { type: 'string', enum: ['gainers', 'losers', 'active'], default: 'gainers' } },
            { name: 'limit', in: 'query', required: false, description: 'Maximum number of ranked equities.', schema: { type: 'integer', minimum: 1, maximum: 10, default: 10 } },
            { name: 'format', in: 'query', required: false, description: 'Response representation.', schema: { type: 'string', enum: ['json', 'markdown'], default: 'json' } },
          ],
          responses: {
            200: {
              description: 'Market movers request completed.',
              headers: {
                'Cache-Control': { schema: { type: 'string' } },
                'X-Webstractor-Cache': { description: 'Whether the versioned Worker cache served the response.', schema: { type: 'string', enum: ['HIT', 'MISS'] } },
              },
              content: {
                'application/json': { schema: { $ref: '#/components/schemas/ContentFreeExtractionResponse' } },
                'text/markdown': { schema: { type: 'string' } },
              },
            },
            400: { description: 'Invalid list, limit, or format.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            429: { description: 'The anonymous daily allowance or standard request limit was exceeded.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            500: { description: 'The market-movers result failed schema validation.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            502: { description: 'Public market movers are temporarily unavailable.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
            504: { description: 'Public market movers timed out.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } },
          },
        },
      },
    },
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'ext_live_ API key',
          description: 'Optional account API key for external integrations using the account credit balance. New accounts receive a one-time 1,000-credit welcome bonus, and signed-in first-party website tools use the same balance automatically. Omit authentication to use the 10-operation anonymous daily allowance.',
        },
      },
      schemas: {
        ContentFreeExtractionResponse: contentFreeExtractionJsonSchema(),
        ExtractionResponse: extractionJsonSchema(),
        ErrorResponse: errorSchema,
      },
    },
  };

  for (const path of Object.values(document.paths)) {
    const operation = (path as any).get;
    operation.security = [{}, { bearerAuth: [] }];
    operation.responses[401] = { description: 'The supplied API key is invalid or revoked.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } };
    operation.responses[402] = { description: 'The account has insufficient credits.', content: { 'application/json': { schema: { $ref: '#/components/schemas/ErrorResponse' } } } };
    operation.responses[200].headers['X-Webstractor-Free-Remaining'] = { description: 'Operations remaining in the anonymous daily allowance after a cache miss.', schema: { type: 'integer', minimum: 0 } };
    operation.responses[200].headers['X-Webstractor-Credits-Used'] = { description: 'Credits committed by this response; absent on cache hits.', schema: { type: 'integer', enum: [0, 1] } };
    operation.responses[200].headers['X-Webstractor-Credits-Remaining'] = { description: 'Exact prepaid balance after this operation.', schema: { type: 'integer' } };
  }

  return new Response(JSON.stringify(document, null, 2), {
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'public, max-age=3600',
      'Content-Type': 'application/vnd.oai.openapi+json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
    },
  });
};
