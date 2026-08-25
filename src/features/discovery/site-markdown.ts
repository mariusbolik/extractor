import { CURRENT_YEAR, alternativePages, platformArticles } from '../marketing/content';
import { isIntegrationArticle } from '../marketing/generated/types';
import { platformPageList } from '../marketing/platform-pages';

const ORIGIN = 'https://webstractor.com';
const API_ORIGIN = 'https://api.webstractor.com/v1';

const apiExample = `~~~sh
curl --get '${API_ORIGIN}/extract' \\
  --data-urlencode 'url=https://example.com/article' \\
  --data-urlencode 'format=markdown'
~~~`;

const searchExample = `~~~sh
curl --get '${API_ORIGIN}/search' \\
  --data-urlencode 'q=Cloudflare Workers documentation' \\
  --data-urlencode 'format=json'
~~~`;

const autocompleteExample = `~~~sh
curl --get '${API_ORIGIN}/autocomplete' \\
  --data-urlencode 'q=cloudflare wor' \\
  --data-urlencode 'format=json'

curl --get '${API_ORIGIN}/autocomplete' \\
  --data-urlencode 'q=headphones' \\
  --data-urlencode 'type=shopping' \\
  --data-urlencode 'format=json'
~~~`;

const xProfileExample = `~~~sh
curl --get '${API_ORIGIN}/x/users' \
  --data-urlencode 'q=@Cloudflare' \
  --data-urlencode 'format=json'
~~~`;

const githubTrendsExample = `~~~sh
curl --get '${API_ORIGIN}/github/trends' \
  --data-urlencode 'timeframe=7d' \
  --data-urlencode 'programmingLanguage=TypeScript' \
  --data-urlencode 'limit=10' \
  --data-urlencode 'format=json'
~~~`;

const modelSearchExample = `~~~sh
curl --get '${API_ORIGIN}/models' \
  --data-urlencode 'q=vision language' \
  --data-urlencode 'type=model' \
  --data-urlencode 'sort=trending' \
  --data-urlencode 'format=json'
~~~`;

const securityAdvisoryExample = `~~~sh
curl --get '${API_ORIGIN}/security/advisories' \
  --data-urlencode 'ecosystem=npm' \
  --data-urlencode 'severity=critical' \
  --data-urlencode 'timeframe=7d' \
  --data-urlencode 'format=json'
~~~`;

const newsExample = `~~~sh
curl --get '${API_ORIGIN}/news' \\
  --data-urlencode 'q=AI infrastructure' \\
  --data-urlencode 'limit=10' \\
  --data-urlencode 'format=json'
~~~`;

const imageExample = `~~~sh
curl --get '${API_ORIGIN}/images' \\
  --data-urlencode 'q=coral reef' \\
  --data-urlencode 'limit=10' \\
  --data-urlencode 'format=json'
~~~`;

const videoExample = `~~~sh
curl --get '${API_ORIGIN}/videos' \\
  --data-urlencode 'q=Cloudflare Workers tutorial' \\
  --data-urlencode 'limit=10' \\
  --data-urlencode 'format=json'
~~~`;

const hotelExample = `~~~sh
curl --get '${API_ORIGIN}/hotels' \\
  --data-urlencode 'q=New York' \\
  --data-urlencode 'checkIn=2026-10-01' \\
  --data-urlencode 'checkOut=2026-10-03' \\
  --data-urlencode 'format=json'
~~~`;

const placeExample = `~~~sh
curl --get '${API_ORIGIN}/places' \\
  --data-urlencode 'q=Brandenburg Gate Berlin' \\
  --data-urlencode 'limit=5' \\
  --data-urlencode 'format=json'
~~~`;

const screenshotExample = `~~~sh
curl --get '${API_ORIGIN}/screenshot' \\
  --data-urlencode 'url=https://example.com/' \\
  --output screenshot.webp
~~~`;

const financeExample = `~~~sh
curl --get '${API_ORIGIN}/finance' \\
  --data-urlencode 'symbol=AAPL' \\
  --data-urlencode 'timeframe=3mo' \\
  --data-urlencode 'quote=EUR' \\
  --data-urlencode 'format=json'
~~~`;

const stockSearchExample = `~~~sh
curl --get '${API_ORIGIN}/finance/search' \\
  --data-urlencode 'q=Apple' \\
  --data-urlencode 'limit=10' \\
  --data-urlencode 'format=json'
~~~`;

const pages: Record<string, string> = {
  '/': `# webstractor.com

> Search the public web and PDF sources, then turn known URLs or bounded PDF uploads into clean Markdown or normalized JSON.

## Search the public web

Call \`GET ${API_ORIGIN}/search\` with a required \`q\`, optional \`limit\` from 1 to 10, optional \`filetype=pdf\`, and \`format=markdown\` or \`format=json\`.

${searchExample}

## Complete a partial query

Call GET ${API_ORIGIN}/autocomplete with a required partial q, optional limit from 1 to 10, optional type=web|shopping|videos|news|images|places|travel, optional locale controls, and format=markdown or format=json.

${autocompleteExample}

## Extract public X profiles and posts

Submit an exact public X profile or post URL to GET ${API_ORIGIN}/extract. Profile extraction includes up to 20 recent posts in newest-first order.

Call GET ${API_ORIGIN}/x/users with one exact handle in q and format=markdown or format=json.

${xProfileExample}

## Search current news

Call \`GET ${API_ORIGIN}/news\` with a required \`q\`, optional \`limit\` from 1 to 50, and \`format=markdown\` or \`format=json\`.

${newsExample}

## Search public images

Call \`GET ${API_ORIGIN}/images\` with a required \`q\`, optional \`limit\` from 1 to 20, and \`format=markdown\` or \`format=json\`.

${imageExample}

## Search public videos

Call GET ${API_ORIGIN}/videos with a required q, optional limit from 1 to 20, and format=markdown or format=json.

${videoExample}

## Search places

Call \`GET ${API_ORIGIN}/places\` with a required address, business, landmark, or local-category query, optional \`limit\` from 1 to 10, and \`format=markdown\` or \`format=json\`. Paired \`lat\` and \`lon\` coordinates can bias results toward a nearby area.

${placeExample}

## Capture a website screenshot

Call \`GET ${API_ORIGIN}/screenshot\` with a public \`url\`, optional bounded \`width\` and \`height\`, optional \`fullPage=true\`, and \`format=webp|png\`. The response contains raw image bytes and successful captures are cached for up to 30 days.

${screenshotExample}

## Get market data

Call \`GET ${API_ORIGIN}/finance\` with a required market \`symbol\`, optional \`timeframe\` from \`1d|5d|1mo|3mo|6mo|1y|5y|max\`, optional three-letter \`quote\` currency, and \`format=markdown|json\`. Omit \`quote\` to preserve the listing currency.

${financeExample}

## Search stocks

Call \`GET ${API_ORIGIN}/finance/search\` with a company name or partial ticker when the exact symbol is unknown.

${stockSearchExample}

## Extract a public URL

Call \`GET ${API_ORIGIN}/extract\` with an absolute public \`url\` and \`format=markdown\` or \`format=json\`. No account is required for 10 successful uncached operations per IP each UTC day. New accounts receive a one-time bonus of 1,000 non-expiring credits. Signed-in website tools and an optional Bearer key use the same account balance.

${apiExample}

## Supported sources

- [Amazon](${ORIGIN}/amazon/): Public products, search results, storefronts, Idea Lists, and shared Wish Lists from supported country stores.
- [Apple App Store](${ORIGIN}/app-store/): Public iPhone and iPad app detail pages as software products.
- [Bluesky](${ORIGIN}/bluesky/): Public profile feeds and individual posts.
- [Google News](${ORIGIN}/google-news/): Public searches, topics, and top stories as article feeds.
- [Hacker News](${ORIGIN}/hacker-news/): Public stories, profiles, listings, and story-search pages as semantic posts and bounded feeds.
- [Google Play](${ORIGIN}/google-play/): Public Android app detail pages as software products.
- [Instagram](${ORIGIN}/instagram/): Public posts, reels, profiles, and recent profile posts.
- [Mastodon](${ORIGIN}/mastodon/): Public statuses from compatible federated instances.
- [Reddit](${ORIGIN}/reddit/): Public posts, communities, and user profiles.
- WeChat Official Accounts: Exact public shared article URLs return one article with exposed text and inline image references.
- Wikipedia: Public article URLs from language sites return canonical content with available revision time and license information.
- [Shopify](${ORIGIN}/shopify/): Public products, collections, and storefront catalogs.
- [WooCommerce](${ORIGIN}/woocommerce/): Public product pages, shops, product-search result pages, and product categories.
- [SoundCloud](${ORIGIN}/soundcloud/): Public tracks, playlists, sets, and creator profiles.
- [Spotify](${ORIGIN}/spotify/): Public music, artist, playlist, and podcast links.
- [TikTok](${ORIGIN}/tiktok/): Public video and photo posts, short links, and creator profiles.
- [Vimeo](${ORIGIN}/vimeo/): Public video metadata.
- [X](${ORIGIN}/x/): Public profiles with recent posts and individual status URLs.
- [YouTube](${ORIGIN}/youtube/): Public videos, channels, and playlists.
- Web pages: Public HTTP and HTTPS content, product-detail, and product-listing pages.

## Documentation

- [Developer documentation](${ORIGIN}/docs/)
- [Flight search playground](${ORIGIN}/flights/): Try a one-way or round-trip flight request in the browser.
- [Web search](${ORIGIN}/docs/search/): Discover relevant public pages through one GET request.
- [Social signals](${ORIGIN}/docs/social/): Search public social conversation and inspect current per-platform signals.
- [GitHub trends](${ORIGIN}/docs/github/): Discover repositories gaining stars by window and programming language.
- [Model discovery](${ORIGIN}/docs/models/): Discover public models, datasets, and hosted apps by topic and ranking.
- [Security advisories](${ORIGIN}/docs/security/): Monitor reviewed vulnerabilities by ecosystem, severity, and publication window.
- [Autocomplete](${ORIGIN}/docs/autocomplete/): Complete partial search input and continue with a ranked web search.
- [X profiles and posts](${ORIGIN}/docs/x/): Extract exact public URLs or resolve one exact handle.
- [News search](${ORIGIN}/docs/news/): Find current public coverage as a normalized article feed.
- [Image search](${ORIGIN}/docs/images/): Find openly licensed images with source and license metadata.
- [Video search](${ORIGIN}/docs/videos/): Find public video pages with available creator, duration, date, description, and thumbnail metadata.
- [Flight search](${ORIGIN}/docs/flights/): Search public one-way and round-trip options with normalized itinerary, price, and carrier details.
- [Hotel search](${ORIGIN}/docs/hotels/): Search public hotel listings for a destination and stay dates.
- [Places](${ORIGIN}/docs/places/): Resolve addresses, businesses, landmarks, and local categories with normalized coordinates.
- [Website screenshots](${ORIGIN}/docs/screenshots/): Capture bounded WebP or PNG images of public pages with 30-day reuse.
- [Finance](${ORIGIN}/docs/finance/): Search stock symbols and retrieve native or converted snapshots with configurable, bounded history.
- [Hosted MCP server](${ORIGIN}/docs/mcp/): Connect to \`${ORIGIN}/mcp\` and call \`search_web\` or \`extract_public_url\`.
- [OpenAPI 3.1](${ORIGIN}/openapi.json)
- [API catalog](${ORIGIN}/.well-known/api-catalog)
- [JSON Schema](${ORIGIN}/schemas/extraction-v1.json)
- [Full agent documentation](${ORIGIN}/llms-full.txt)
- [Pricing](${ORIGIN}/pricing/)
- [Contact](${ORIGIN}/contact/)
`,
  '/docs/': `# webstractor.com developer documentation

> Search the public web or send a known page URL and receive Markdown or normalized JSON.

${apiExample}

## Documentation

- [Quickstart](${ORIGIN}/docs/quickstart/)
- [Web search](${ORIGIN}/docs/search/)
- [Social signals](${ORIGIN}/docs/social/)
- [GitHub trends](${ORIGIN}/docs/github/)
- [Model discovery](${ORIGIN}/docs/models/)
- [Security advisories](${ORIGIN}/docs/security/)
- [Autocomplete](${ORIGIN}/docs/autocomplete/)
- [X profiles and posts](${ORIGIN}/docs/x/)
- [News search](${ORIGIN}/docs/news/)
- [Image search](${ORIGIN}/docs/images/)
- [Video search](${ORIGIN}/docs/videos/)
- [Flight search](${ORIGIN}/docs/flights/)
- [Hotel search](${ORIGIN}/docs/hotels/)
- [Place search](${ORIGIN}/docs/places/)
- [Website screenshots](${ORIGIN}/docs/screenshots/)
- [Finance](${ORIGIN}/docs/finance/)
- [Hosted MCP server](${ORIGIN}/docs/mcp/)
- [API reference](${ORIGIN}/docs/api/)
- [API keys](${ORIGIN}/docs/authentication/)
- [Billing and credits](${ORIGIN}/docs/billing/)
- [JSON schema](${ORIGIN}/docs/schema/)
- [Supported sources](${ORIGIN}/docs/sources/)
- [Limits and caching](${ORIGIN}/docs/limits/)
- [Limitations](${ORIGIN}/docs/limitations/)
`,
  '/docs/authentication/': `# webstractor.com API keys

The public APIs provide 10 successful uncached operations per IP each UTC day without an account. New free accounts receive a one-time bonus of 1,000 non-expiring credits. The homepage and platform playgrounds use a valid Hanko session automatically. For external integrations, create up to three active keys in the private dashboard and send the key only as:

\`Authorization: Bearer ext_live_…\`

The complete key is shown once and stored only as a cryptographic hash. Never copy the Hanko session cookie into an integration. Cache lookup happens before authentication, so hits are free. On a miss, invalid or revoked keys return HTTP 401. Successful cacheable work uses one account credit; errors refund the reservation. An account with insufficient credits returns HTTP 402.

See [billing and credits](${ORIGIN}/docs/billing/) and the [API reference](${ORIGIN}/docs/api/).

Example endpoint: \`GET ${API_ORIGIN}/extract\`.
`,
  '/docs/billing/': `# webstractor.com billing and credits

Prepaid credits cost $0.49 per 1,000 successful uncached operations and never expire. Exact purchases from $10.00 through $4,900.00 grant \`floor(amount_cents × 1,000 / 49)\` credits; $100 grants 204,081 credits.

Add prepaid credits in the dashboard through Dodo Payments' hosted checkout. Manual top-ups are one-time purchases. Optional automatic funding is off by default and requires a separate hosted mandate approval, a balance threshold, a top-up amount, and a maximum pre-tax subtotal per UTC calendar month. There is no postpaid usage.

Dodo Payments acts as merchant of record. Credits are granted only after a successful signed payment webhook. Failed charges create no credits or debt. webstractor.com sends billing-address alerts at 80%, 90%, and 100% usage with a direct top-up link. Refunds and disputes reverse the complete original grant and can make a balance negative, blocking paid cache misses until replenished.

Prepaid keys apply to \`GET ${API_ORIGIN}/extract\` and the other public GET APIs.
`,
  '/docs/quickstart/': `# webstractor.com quickstart

Call \`GET ${API_ORIGIN}/extract\` with a required public \`url\` and optional \`format\` of \`json\` or \`markdown\`.

${apiExample}

Always submit an ordinary public page URL a person could open in a browser.

Remote PDF URLs are supported. Local PDF files up to 5 MB and 100 pages can be sent to \`POST ${API_ORIGIN}/extract?format=markdown\` in the multipart \`file\` field. Uploads are parsed in memory, never stored, and never edge-cached. Image-only PDFs require OCR and are not supported.
`,
  '/docs/search/': `# webstractor.com web search

Call \`GET ${API_ORIGIN}/search\` to discover public pages when no exact URL is known.

- \`q\`: required query, up to 200 characters.
- \`limit\`: optional integer from 1 to 10; default 10.
- \`format\`: optional \`json\` (default) or \`markdown\`.
- \`language\`: optional canonical BCP 47 tag; default \`en-US\`.
- \`country\`: optional two-letter country; default \`US\`.
- \`site\`: optional hostname restriction.
- \`filetype\`: optional \`any\` (default) or \`pdf\` for direct PDF links only.

${searchExample}

JSON uses schema version 1 with a \`web-search\` feed containing ordered \`document\` items. Each item has a title, URL, and short snippet. Safe search remains strict. Call \`GET ${API_ORIGIN}/extract\` on selected URLs for full page content.
`,
  '/docs/social/': `# observe.social social signals API

Use \`GET ${API_ORIGIN}/social/search\` for bounded public topic discovery and \`GET ${API_ORIGIN}/social/trends\` for current per-platform public signals. Both return a schema-v1 feed or raw Markdown and cache successful results for one hour.

## GET /v1/social/search

- \`q\`: required social topic query, up to 200 characters.
- \`limit\`: optional 1–10 results per available platform; default 5.
- \`mode\`: optional global discovery mode; \`rising\` (default), \`popular\`, or \`latest\`.
- \`window\`: optional global observation window; \`1h\`, \`24h\` (default), or \`7d\`.
- \`language\` and \`country\`: optional locale controls.
- \`format\`: \`json\` (default) or \`markdown\`.

Public topic search includes X, Bluesky, Reddit, Quora, Google News, Hacker News, YouTube, DEV, and Stack Overflow where they return usable matches. The global mode and window change each group’s native ordering without creating a synthetic cross-platform score. Known X post/profile URLs and exact handles remain available through the extraction endpoints.

## GET /v1/social/trends

- \`limit\`: optional 1–10 current items per available platform; default 5.
- \`mode\`: optional global discovery mode; \`rising\` (default), \`popular\`, or \`latest\`.
- \`window\`: optional global observation window; \`1h\`, \`24h\` (default), or \`7d\`.
- \`format\`: \`json\` (default) or \`markdown\`.

Available current items from X, Bluesky, Reddit, Hacker News, GitHub, DEV, Substack, and Stack Overflow are returned by platform. Rising items expose measured change when a short-lived observation baseline exists and otherwise identify the native order used while a baseline is collected. Popular favors source-native engagement, and Latest favors recency. Similar topics can name corroborating sources, but the service never creates a synthetic cross-platform trend score.
`,
  '/docs/github/': `# webstractor.com GitHub repository trends

Call \`GET ${API_ORIGIN}/github/trends\` to discover public repositories with current star momentum.

- \`timeframe\`: optional \`1d|7d|30d\`; default \`1d\`.
- \`programmingLanguage\`: optional language such as TypeScript, Python, C++, or Jupyter Notebook.
- \`limit\`: optional integer from 1 to 25; default 10.
- \`format\`: optional \`json\` (default) or \`markdown\`.

${githubTrendsExample}

JSON uses schema version 1 with a \`github-trends\` feed containing ranked repository documents. Items can expose repository owner and name, programming language, total stars, forks, stars in the selected period, rank, and timeframe. Successful requests are cached for one hour. The hosted MCP server exposes the same cache through \`discover_github_trends\`.
`,
  '/docs/models/': `# webstractor.com model discovery

Call \`GET ${API_ORIGIN}/models\` to discover public models, datasets, and hosted apps.

- \`q\`: optional topic, task, model family, or organization query.
- \`type\`: \`model|dataset|space\`; default \`model\`.
- \`sort\`: \`trending|downloads|likes|newest\`; default \`trending\`.
- \`limit\`: 1–20; default 10.
- \`format\`: \`json\` or \`markdown\`.

${modelSearchExample}

Results retain the selected live catalog ranking and available download, like, task, library, tag, creation, and modification fields. Private entries and model files are not requested. Successful results are cached for one hour and shared with the \`discover_models\` MCP tool.
`,
  '/docs/security/': `# webstractor.com security advisory intelligence

Call \`GET ${API_ORIGIN}/security/advisories\` to discover reviewed, non-withdrawn public software advisories.

- \`identifier\`: optional complete CVE or GHSA identifier.
- \`ecosystem\`: optional package ecosystem; default \`any\`.
- \`severity\`: \`any|unknown|low|medium|high|critical\`.
- \`timeframe\`: \`any|1d|7d|30d\`; default \`7d\`.
- \`limit\`: 1–50; default 20.
- \`format\`: \`json\` or \`markdown\`.

${securityAdvisoryExample}

Items expose available CVE, GHSA, CVSS, CWE, affected-package, vulnerable-version, and first-patched-version fields. This monitoring feed is not a vulnerability scan. Successful results are cached for one hour and shared with \`discover_security_advisories\`.
`,
  '/docs/autocomplete/': `# webstractor.com search autocomplete

Call GET ${API_ORIGIN}/autocomplete to complete partial public search input.

- q: required partial query, up to 200 characters.
- limit: optional integer from 1 to 10; default 10.
- type: optional web (default), shopping, videos, news, images, places, or travel. maps is accepted as an alias of places.
- format: optional json (default) or markdown.
- language: optional canonical BCP 47 tag; default en-US.
- country: optional two-letter country; default US.

${autocompleteExample}

JSON uses schema version 1 with an autocomplete feed containing ordered document items. Each item contains a suggestion and links to the matching Webstractor search request for that type. Strict filtering remains enabled. Successful requests may be cached for up to one hour.
`,
  '/docs/x/': `# webstractor.com X profiles and posts

Submit an exact public X profile or post URL to GET ${API_ORIGIN}/extract. Profile extraction includes up to 20 recent posts in newest-first order.

Use GET ${API_ORIGIN}/x/users with one exact handle in q, with or without @. Results use an x-user-search feed containing at most one semantic profile entity. Unavailable counts are omitted.

${xProfileExample}

Keyword post search and broad profile discovery are not supported because X requires sign-in for those operations. No account session, copied cookies, proxy, or browser rendering is used.
`,
  '/docs/news/': `# webstractor.com news search

Call \`GET ${API_ORIGIN}/news\` for current public news coverage.

- \`q\`: required query, up to 200 characters.
- \`limit\`: optional integer from 1 to 50; default 10.
- \`format\`: optional \`json\` (default) or \`markdown\`.
- \`language\`: optional canonical BCP 47 tag; default \`en-US\`.
- \`country\`: optional two-letter country; default \`US\`.
- \`timeframe\`: optional \`any|1h|1d|7d|30d\`; default \`any\`.

${newsExample}

JSON uses schema version 1 with a \`google-news\` feed containing \`article\` items. A recent timeframe excludes undated and older articles. Complete publisher bodies, personalized feeds, and pagination are not included.
`,
  '/docs/images/': `# webstractor.com image search

Call \`GET ${API_ORIGIN}/images\` to find openly licensed public images.

- \`q\`: required query, up to 200 characters.
- \`limit\`: optional integer from 1 to 20; default 10.
- \`format\`: optional \`json\` (default) or \`markdown\`.
- \`usage\`: optional \`all|commercial|modify|commercial-and-modify\`.
- \`orientation\`: optional \`any|landscape|portrait|square\`.

${imageExample}

JSON uses schema version 1 with an \`image-search\` feed. Document items include public source pages and image media, plus creator, dimensions, description, and license metadata when available. Always follow the returned license requirements. Successful searches may be cached for up to one hour.
`,
  '/docs/videos/': `# webstractor.com video search

Call GET ${API_ORIGIN}/videos to find public video pages.

- q: required query, up to 200 characters.
- limit: optional integer from 1 to 20; default 10.
- format: optional json (default) or markdown.
- language: optional canonical BCP 47 tag; default en-US.
- country: optional two-letter country; default US.
- platform: optional any for public video pages from supported sources (default), or youtube for YouTube-only results.
- sort: optional relevance (default) or date for newest-first results. Use date when the user asks for the latest video.

${videoExample}

JSON uses schema version 1 with a video-search feed containing semantic video items. Public source-page links and available creator, publication time, displayed relative upload time, description, duration, exact view count, and thumbnail metadata are returned. For “latest video of Taylor Swift,” send q=Taylor Swift official, platform=youtube, and sort=date; the first item is the newest matching artist upload. Omit official when the user wants any recent video about the subject. Safe search remains strict, direct streams are not returned, and successful searches may be cached for up to one hour.
`,
  '/docs/flights/': `# webstractor.com flight search

Call \`GET ${API_ORIGIN}/flights\` to search public one-way or round-trip flight options.

- \`origin\` and \`destination\`: required airport code, city, or location ID.
- \`departure\`: required \`YYYY-MM-DD\` date.
- \`return\`: optional \`YYYY-MM-DD\` return date; results then include outbound and return slices.
- \`adults\`: optional integer from 1 to 9; default 1.
- \`currency\`: optional three-letter ISO currency; default USD.
- \`limit\`: optional integer from 1 to 30; default 20.
- \`format\`: optional \`json\` (default) or \`markdown\`.
- \`language\` and \`country\`: optional locale controls.

Use \`GET ${API_ORIGIN}/flights/autocomplete?q=<partial location>\` before a search when you need public airport, city, or station matches.

JSON uses schema version 1 with a \`flight-search\` feed. Document items expose available local times, stops, carriers, aircraft, and ordered \`flightSlices\`. \`flightPrice\` is an integer in the selected currency’s minor unit; use \`flightPriceDisplay\` for display. Prices and availability can change. Successful searches may be cached for up to one hour.
`,
  '/docs/hotels/': `# webstractor.com hotel search

Call \`GET ${API_ORIGIN}/hotels\` to search public hotel listings.

- \`q\`: required destination query.
- \`checkIn\` and \`checkOut\`: required \`YYYY-MM-DD\` dates.
- \`adults\`: optional integer from 1 to 9; default 2.
- \`currency\`: optional three-letter ISO currency; default USD.
- \`limit\`: optional integer from 1 to 20; default 10.
- \`format\`: optional \`json\` (default) or \`markdown\`.
- \`language\` and \`country\`: optional locale controls.

${hotelExample}

JSON uses schema version 1 with a \`hotel-search\` feed. Document items expose available listing prices, ratings, star class, and coordinates. \`hotelPrice\` is an integer in the selected currency’s minor unit; use \`hotelPriceDisplay\` for display. Booking links are omitted. Prices and availability can change. Successful searches may be cached for up to one hour.
`,
  '/flights/': `# webstractor.com flight search playground

> Try the public flight search API with a route, departure date, optional return date, number of adults, and price currency.

Call \`GET ${API_ORIGIN}/flights\` for public one-way or round-trip flight options. Results are Markdown or schema-v1 JSON with local itinerary times, stops, carriers, aircraft when available, and prices in integer minor units.

- \`origin\` and \`destination\`: airport code, city, or location ID.
- \`departure\`: required \`YYYY-MM-DD\` date.
- \`return\`: optional \`YYYY-MM-DD\` date.
- \`adults\`: 1–9; default 1.
- \`currency\`: three-letter ISO currency; default USD.
- \`format\`: \`json\` or \`markdown\`.

Use \`GET ${API_ORIGIN}/flights/autocomplete?q=<partial location>\` to resolve airport, city, or station input first. Flight results are public availability information, not bookings; prices and availability can change.
`,
  '/docs/places/': `# webstractor.com place search

Call \`GET ${API_ORIGIN}/places\` to resolve an address, business, landmark, or local-category query.

- \`q\`: required address, business, landmark, or local-category query, up to 200 characters.
- \`limit\`: optional integer from 1 to 10; default 5.
- \`format\`: optional \`json\` (default) or \`markdown\`.
- \`language\`: optional canonical BCP 47 tag; default \`en\`.
- \`country\`: optional two-letter hard filter.
- \`lat\` and \`lon\`: optional paired location bias.
- \`type\`: optional \`any|house|street|locality|city|county|state|country|other\`.

${placeExample}

JSON uses schema version 1 with a \`place-search\` feed. Document items can include latitude, longitude, address, category, country code, website, phone, opening hours, open/closed status, rating, review count, an image, and a canonical map link. This is a submitted search rather than autocomplete. Results are bounded and ranked, not an exhaustive business directory. Unavailable ratings, hours, and reviews are omitted. When a result includes OpenStreetMap data, the required attribution is retained. Successful searches may be cached for up to one hour.
`,
  '/docs/screenshots/': `# webstractor.com website screenshot API

Call \`GET ${API_ORIGIN}/screenshot\` to capture a deterministic, unauthenticated public webpage as raw WebP or PNG image bytes.

- \`url\`: required absolute public HTTP or HTTPS URL, up to 2,048 characters.
- \`width\`: optional viewport width from 320 to 1,920; default 1,440.
- \`height\`: optional viewport height from 240 to 1,080; default 900.
- \`fullPage\`: optional \`true|false\`; default \`false\`. Full pages are limited to 10,000 vertical pixels.
- \`format\`: optional \`webp|png\`; default \`webp\` at quality 82.

${screenshotExample}

Successful images up to 10 MB are cached for 30 days. Identical cache hits are free; a successful uncached capture uses one anonymous allowance operation or account credit. The endpoint accepts no cookies, credentials, private URLs, custom headers, scripts, selectors, custom delays, or authenticated sessions. There is no caller-controlled refresh bypass.
`,
  '/docs/finance/': `# webstractor.com finance API

Call \`GET ${API_ORIGIN}/finance\` with a required \`symbol\`, optional \`timeframe\`, optional three-letter \`quote\` currency, and \`format=json|markdown\`.

${financeExample}

Symbols are canonicalized to uppercase and contain at most 32 supported characters. Timeframes are \`1d\`, \`5d\`, \`1mo\`, \`3mo\`, \`6mo\`, \`1y\`, \`5y\`, and \`max\`. History is capped at 512 points. Without \`quote\`, values remain in the listing currency. With \`quote=EUR\` or another three-letter currency, the snapshot and history are converted in the same one-credit operation and include listing-currency and exchange-rate metadata. Successful responses may be cached for five minutes.

Use \`GET ${API_ORIGIN}/finance/search?q=Apple&limit=10&format=json\` to resolve company names or partial tickers into equity listings. Successful stock searches may be cached for one hour.
`,
  '/docs/mcp/': `# webstractor.com hosted MCP server

Connect an MCP-compatible client to the public stateless Streamable HTTP endpoint at \`${ORIGIN}/mcp\`. No account, API key, or OAuth flow is required.

## Tool: extract_public_url

- \`url\`: required absolute public HTTP or HTTPS page URL.
- \`format\`: optional \`markdown\` (default) or \`json\`.
- \`focus\`: optional short topic such as \`pricing\`, \`features\`, or \`FAQ\`.

Exact public WeChat Official Account article URLs are supported. Account pages, article search, drafts, comments, media downloads, and verification-required articles are unavailable.

Public article URLs on language Wikipedia sites are supported. Submit the normal \`/wiki/...\` article URL; search, edit, history, special, talk, and account pages are unavailable.

Public Hacker News story, profile, listing, and story-search pages are supported. Feeds contain at most 30 stories with discussion and submitted-page URLs when available. Comment bodies and comment searches are not extracted.

See [Hacker News extraction capabilities](${ORIGIN}/hacker-news/).

## Tool: search_web

- \`query\`: required public web query, up to 200 characters.
- \`format\`: optional \`markdown\` (default) or \`json\`.
- \`limit\`: optional integer from 1 to 10.
- \`language\` and \`country\`: optional locale controls.

## Tool: discover_github_trends

- \`timeframe\`: optional \`1d\` (default), \`7d\`, or \`30d\`.
- \`programmingLanguage\`: optional programming-language filter.
- \`limit\`: optional integer from 1 to 25.
- \`format\`: optional \`json\` (default) or \`markdown\`.

## Tool: discover_models

- \`query\`: optional topic, task, model family, or organization.
- \`type\`: \`model|dataset|space\`.
- \`sort\`: \`trending|downloads|likes|newest\`.
- \`limit\`: optional integer from 1 to 20.

## Tool: discover_security_advisories

- \`identifier\`: optional complete CVE or GHSA identifier.
- \`ecosystem\`, \`severity\`, and \`timeframe\`: optional advisory filters.
- \`limit\`: optional integer from 1 to 50.

## Tool: get_x_profile

- \`handle\`: required exact public X handle, with or without @.
- \`format\`: optional \`json\` (default) or \`markdown\`.

## Tool: search_news

- \`query\`: required news query.
- \`limit\`: optional integer from 1 to 50.
- \`language\`, \`country\`, and \`timeframe\`: optional effective filters.

## Tool: search_images

- \`query\`: required image query, up to 200 characters.
- \`format\`: optional \`json\` (default) or \`markdown\`.
- \`limit\`: optional integer from 1 to 20.
- \`usage\` and \`orientation\`: optional image filters.

## Tool: search_videos

- \`query\`: required video query, up to 200 characters.
- \`format\`: optional \`json\` (default) or \`markdown\`.
- \`limit\`: optional integer from 1 to 20.
- \`language\` and \`country\`: optional locale controls.
- \`platform\`: optional \`any\` or \`youtube\`.
- \`sort\`: optional \`relevance\` or newest-first \`date\`; use \`date\` for latest-video requests.

## Tool: search_places

- \`query\`: required address, business, landmark, or local-category query, up to 200 characters.
- \`format\`: optional \`json\` (default) or \`markdown\`.
- \`limit\`: optional integer from 1 to 10.
- \`language\`, \`country\`, paired \`lat\`/\`lon\`, and \`type\`: optional place controls.

## Tool: search_hotels

- \`query\`: required destination query.
- \`checkIn\` and \`checkOut\`: required \`YYYY-MM-DD\` dates.
- \`adults\`: optional 1–9; default 2.
- \`currency\`: optional three-letter ISO currency; default USD.
- \`limit\`: optional integer from 1 to 20.

## Tool: get_market_data

- \`symbol\`: required market symbol.
- \`timeframe\`: optional finance range.
- \`quote\`: optional three-letter output currency. Pass it directly instead of making a separate currency-pair call.
- \`format\`: optional \`json\` (default) or \`markdown\`.

## Tool: search_stocks

- \`query\`: required company name, brand, or partial ticker.
- \`limit\`: optional integer from 1 to 10.
- \`format\`: optional \`json\` (default) or \`markdown\`.

Use search for discovery, then extract selected result URLs for full content. Markdown is best for reading and summarizing. JSON follows webstractor.com schema version 1. MCP calls share cache entries and limits with \`GET ${API_ORIGIN}/search\` and \`GET ${API_ORIGIN}/extract\`. Do not send credentials, cookies, private URLs, or private data.

- [MCP Server Card](${ORIGIN}/.well-known/mcp/server-card.json)
- [Limits and caching](${ORIGIN}/docs/limits/)
`,
  '/docs/api/': `# webstractor.com API reference

## GET /v1/extract

- \`url\`: required absolute public HTTP or HTTPS URL, up to 2,048 characters.
- \`format\`: optional \`json\` (default) or \`markdown\`.
- \`focus\`: optional topic from 1 to 80 characters.

## POST /v1/extract

- Multipart \`file\`: required PDF up to 5 MB and 100 pages.
- \`format\`: optional \`json\` (default) or \`markdown\`.
- Uploads are parsed in memory and are never stored or cached.

## GET /v1/screenshot

- \`url\`: required absolute public HTTP or HTTPS URL, up to 2,048 characters.

## GET /v1/models

- Optional \`q\`, \`type=model|dataset|space\`, \`sort=trending|downloads|likes|newest\`, and \`limit=1..20\`.

## GET /v1/security/advisories

- Optional complete CVE or GHSA \`identifier\`, package \`ecosystem\`, \`severity\`, \`timeframe=any|1d|7d|30d\`, and \`limit=1..50\`.
- \`width\`: optional integer from 320 to 1,920; default 1,440.
- \`height\`: optional integer from 240 to 1,080; default 900.
- \`fullPage\`: optional boolean; default false, with a 10,000-pixel vertical limit.
- \`format\`: optional \`webp\` (default) or \`png\`.
- Success returns raw image bytes rather than schema-v1 JSON.

## GET /v1/search

- \`q\`: required query, up to 200 characters.
- \`limit\`: optional integer from 1 to 10.
- \`format\`: optional \`json\` (default) or \`markdown\`.
- \`filetype\`: optional \`any\` (default) or \`pdf\`.

## GET /v1/social/search

- \`q\`: required social topic query, up to 200 characters.
- \`limit\`: optional integer from 1 to 10 per available platform; default 5.
- \`mode\`: optional \`rising\` (default), \`popular\`, or \`latest\`, applied across available platform groups.
- \`window\`: optional \`1h\`, \`24h\` (default), or \`7d\`.
- \`language\` and \`country\`: optional locale controls.
- \`format\`: optional \`json\` (default) or \`markdown\`.

Results are a \`social-search\` feed. Public platforms are shown independently; unavailable platforms are omitted. Known X post/profile URLs and exact handles remain available through the extraction endpoints.

## GET /v1/social/trends

- \`limit\`: optional integer from 1 to 10 current items per available platform; default 5.
- \`mode\`: optional \`rising\` (default), \`popular\`, or \`latest\`.
- \`window\`: optional \`1h\`, \`24h\` (default), or \`7d\`.
- \`format\`: optional \`json\` (default) or \`markdown\`.

Results are a \`social-trends\` feed. Available items can expose their source-native metric, measured delta and velocity, rank change, and qualification reason. Cross-source corroboration is reported without a merged score.

## GET /v1/autocomplete

- q: required partial query, up to 200 characters.
- limit: optional integer from 1 to 10.
- type: optional web (default), shopping, videos, news, images, places, or travel. maps is accepted as an alias of places.
- language and country: optional locale controls.
- format: optional json (default) or markdown.

## GET /v1/news

- \`q\`: required news query, up to 200 characters.
- \`limit\`: optional integer from 1 to 50.
- \`format\`: optional \`json\` (default) or \`markdown\`.

## GET /v1/images

- \`q\`: required image query, up to 200 characters.
- \`limit\`: optional integer from 1 to 20.
- \`format\`: optional \`json\` (default) or \`markdown\`.

## GET /v1/videos

- \`q\`: required video query, up to 200 characters.
- \`limit\`: optional integer from 1 to 20.
- \`format\`: optional \`json\` (default) or \`markdown\`.
- \`language\` and \`country\`: optional locale controls.
- \`platform\`: optional \`any\` or \`youtube\`.

## GET /v1/flights

- \`origin\` and \`destination\`: required airport code, city, or location ID.
- \`departure\`: required \`YYYY-MM-DD\` date.
- \`return\`: optional \`YYYY-MM-DD\` date for paired round-trip itineraries.
- \`adults\`: optional 1–9; default 1.
- \`currency\`: optional three-letter ISO currency; default \`USD\`.
- \`limit\`: optional 1–30; default 20.
- \`format\`: optional \`json\` (default) or \`markdown\`.

## GET /v1/flights/autocomplete

- \`q\`: required partial airport, city, station, or IATA-code query, 2–120 characters.
- \`format\`: optional \`json\` (default) or \`markdown\`.

## GET /v1/hotels

- \`q\`: required destination query.
- \`checkIn\` and \`checkOut\`: required \`YYYY-MM-DD\` dates.
- \`adults\`: optional 1–9; default 2.
- \`currency\`: optional three-letter ISO currency; default \`USD\`.
- \`limit\`: optional 1–20; default 10.
- \`format\`: optional \`json\` (default) or \`markdown\`.

## GET /v1/places

- \`q\`: required place name or address, up to 200 characters.
- \`limit\`: optional integer from 1 to 10.
- \`format\`: optional \`json\` (default) or \`markdown\`.

## GET /v1/finance

- \`symbol\`: required market symbol, up to 32 characters.
- \`timeframe\`: optional \`1d|5d|1mo|3mo|6mo|1y|5y|max\`.
- \`quote\`: optional three-letter output currency such as \`EUR\`.
- \`format\`: optional \`json\` (default) or \`markdown\`.

## GET /v1/finance/search

- \`q\`: required company name, brand, or partial ticker, up to 200 characters.
- \`limit\`: optional integer from 1 to 10.
- \`format\`: optional \`json\` (default) or \`markdown\`.

JSON responses use schema version \`1\` and contain the shared fields \`type\`, \`source\`, \`id\`, \`url\`, \`title\`, \`author\`, \`publishedAt\`, \`media\`, and \`attributes\`. Singular extraction entities also include Markdown \`content\`. The semantic \`type\` is \`document\`, \`article\`, \`product\`, \`post\`, \`profile\`, \`video\`, \`audio\`, or \`feed\`. Feed and profile responses contain structured \`items\` and omit \`content\` from both the root and nested items. Errors use an \`error\` object with \`code\` and \`message\`.

See the [schema guide](${ORIGIN}/docs/schema/), [JSON Schema](${ORIGIN}/schemas/extraction-v1.json), and [OpenAPI 3.1 document](${ORIGIN}/openapi.json) for the machine-readable contracts.
`,
  '/docs/schema/': `# webstractor.com JSON response schema

Every successful JSON response uses \`schemaVersion: 1\` and a semantic \`type\`: \`document\`, \`article\`, \`product\`, \`post\`, \`profile\`, \`video\`, \`audio\`, or \`feed\`.

The schema applies to successful JSON responses from \`GET ${API_ORIGIN}/extract\`, \`GET ${API_ORIGIN}/search\`, \`GET ${API_ORIGIN}/social/search\`, \`GET ${API_ORIGIN}/social/trends\`, \`GET ${API_ORIGIN}/autocomplete\`, \`GET ${API_ORIGIN}/news\`, \`GET ${API_ORIGIN}/images\`, \`GET ${API_ORIGIN}/videos\`, \`GET ${API_ORIGIN}/flights\`, \`GET ${API_ORIGIN}/hotels\`, \`GET ${API_ORIGIN}/places\`, \`GET ${API_ORIGIN}/finance\`, and \`GET ${API_ORIGIN}/finance/search\`.

The common fields are \`source\`, \`id\`, \`url\`, \`title\`, \`author\`, \`publishedAt\`, \`media\`, and \`attributes\`. Singular extraction entities include Markdown \`content\`. Feed and profile JSON omit \`content\` from the root and their structured \`items\`; request Markdown for the readable combined collection. Common nullable fields are present with \`null\` when unavailable, and optional type-specific attributes are omitted.

Product \`attributes.price\` and variant \`price\` values are non-negative integers in the currency's minor unit. For example, \`1999\` with \`EUR\` means €19.99. \`priceDisplay\` is presentation text.

Finance document attributes can include \`tickerSymbol\`, \`exchange\`, effective \`currency\`, \`listingCurrency\`, \`quoteCurrency\`, \`exchangeRate\`, \`exchangeRateTimestamp\`, \`instrumentType\`, quote fields, \`marketState\`, \`historyTimeframe\`, \`historyInterval\`, bounded \`history\`, and market \`events\`. Finance feeds from stock search contain equity documents and effective \`resultCount\`. Market prices are decimal quote values; the integer minor-unit rule applies only to product prices.

- [JSON Schema Draft 2020-12](${ORIGIN}/schemas/extraction-v1.json)
- [OpenAPI 3.1](${ORIGIN}/openapi.json)
`,
  '/docs/sources/': `# Supported webstractor.com sources

Submit normal public browser URLs to \`GET ${API_ORIGIN}/extract\`.

- Web: public HTTP and HTTPS content pages, including supported product details and repeated product listings.
- Amazon: public product detail, search, storefront, Idea List, and shared Wish List pages. Results may be cached for up to one hour.
- Apple App Store: public app detail pages containing a numeric app ID. Results are software product entities.
- Bluesky: public profile feeds and individual public post pages.
- Google News: public search, topic, and top-stories pages. Feeds contain up to 50 article entities.
- [Hacker News](${ORIGIN}/hacker-news/): public stories, profiles, listings, and story-search pages. Feeds contain at most 30 story posts; comment bodies and comment searches are excluded.
- Google Play: public app detail pages containing an Android package ID. Results are software product entities.
- Instagram: public post, reel, and profile pages with exposed carousel media, profile details, and recent posts when available.
- Mastodon: public statuses, account feeds, and hashtag feeds on compatible instances.
- Discourse: public community roots and topic listings; reply feeds and comment bodies are excluded.
- Substack: public publication roots and archives; paywalled bodies and subscriber data are excluded.
- Hugging Face catalog discovery: use \`GET ${API_ORIGIN}/models\` for public models, datasets, and Spaces.
- GitHub Advisory Database: use \`GET ${API_ORIGIN}/security/advisories\` for reviewed, non-withdrawn advisories.
- Shopify: public product pages, collections, and storefront homepages. Submit the normal storefront URL; catalog feeds contain up to 50 products.
- WeChat Official Accounts: exact public shared article URLs with exposed title, account name, article text, and inline image references.
- Wikipedia: public article URLs from language sites with canonical title, article content, available revision time, and license information.
- WooCommerce: public product pages, shop and storefront pages, product-search result pages, and supported product-category pages. Results use product entities with integer minor-unit prices.
- SoundCloud: public tracks, playlists, sets, and creator profiles.
- Spotify: public tracks, albums, artists, playlists, podcast shows, and episodes.
- TikTok: public video posts, photo posts, short links, and creator profiles with up to ten recent posts.
- Vimeo: public video pages, including supported channel, group, showcase, and On Demand links.
- Reddit: public post, subreddit, community, and user profile pages.
- X: public x.com and twitter.com profile pages with recent posts, plus individual status pages.
- YouTube: public video, Shorts, channel, handle, user, and playlist pages.

Private sources, credentials, stories, transcripts, media downloads, Bluesky reply threads, and complete Reddit comment trees are not supported.
`,
  '/docs/limits/': `# webstractor.com limits and caching

The public \`GET ${API_ORIGIN}/search\`, \`GET ${API_ORIGIN}/extract\`, screenshot and related search APIs, plus PDF uploads to \`POST ${API_ORIGIN}/extract\`, allow 60 uncached requests per client per 60 seconds. Screenshot requests and high-cost extraction work additionally share the limit of at most 5 high-cost requests per client per 60 seconds.

- Single entities and pages may be cached at the edge for up to 30 days.
- Products, profiles, and feeds may be cached for up to 1 hour.
- Web searches may be cached for up to 1 hour.
- Social topic searches and current signal feeds may be cached for up to 1 hour.
- Autocomplete suggestions may be cached for up to 1 hour.
- News searches may be cached for up to 1 hour.
- Image searches may be cached for up to 1 hour.
- Video searches may be cached for up to 1 hour.
- Place searches may be cached for up to 1 hour.
- Website screenshots may be cached for up to 30 days.
- Errors are not cached.
- URLs may contain up to 2,048 characters.
- Extracted results may contain up to 2 MB.
- Screenshot viewports are limited to 320–1,920 by 240–1,080 pixels at device scale factor 1.
- Full-page screenshots are limited to 10,000 vertical pixels and screenshot responses to 10 MB.
- PDF uploads may contain up to 5 MB and 100 pages. They are never cached.
- Only public HTTP and HTTPS URLs are accepted.
`,
  '/docs/limitations/': `# webstractor.com limitations

webstractor.com is designed for straightforward extraction of public content through \`GET ${API_ORIGIN}/extract\`.

- CAPTCHAs are not bypassed or solved.
- Login walls, private pages, paywalls, age gates, and other access controls are not bypassed.
- Callers cannot select a server, country, region, or request location. Cloudflare selects the infrastructure location automatically.
- Cookies, authorization headers, custom request headers, and browser sessions cannot be supplied.
- Highly interactive, protected, or region-locked pages may return incomplete content or fail.
- Reddit comment trees, YouTube transcripts or media, and private or deleted X content are not provided.
`,
  '/pricing/': `# webstractor.com pricing

> Simple prepaid pricing: $0.49 / 1,000 credits.

Each successful uncached extraction, search, finance, or website screenshot request counts as one credit.

Credits never expire and form the hard usage cap. New accounts receive 1,000 welcome credits once. Buy an exact one-time amount from $10.00 to $4,900.00 whenever you need more. Optional capped automatic funding can be authorized separately and runs only when the prepaid balance reaches the customer's threshold. Anonymous callers receive 10 successful uncached operations per IP each UTC day. The website tools use the account session automatically, while external integrations use an API key. Identical cache hits are free, and the 60-per-minute protection still applies. Manage credits, automatic funding, and API keys in the private [dashboard](${ORIGIN}/dashboard/). API usage is documented at \`GET ${API_ORIGIN}/extract\`.

## Pricing FAQ

- **Is there a free tier?** Yes: 10 successful uncached requests per IP each UTC day without an account, plus a one-time 1,000-credit welcome bonus for new accounts.
- **How do API credits work?** Each successful uncached account operation uses one non-expiring welcome or purchased credit.
- **Are failed requests charged?** No. Failed work releases its reservation, and cache hits are free.
- **What happens at zero credits?** Uncached account requests return HTTP 402 until credits are added.
- **Is there a monthly plan?** No scheduled monthly plan is required. Funding uses one-time pay-as-you-go top-ups, with optional capped automatic funding triggered by a low balance.
- **What are the rate limits?** The standard limit is 60 uncached requests per client per minute, with 5 high-cost extraction or screenshot requests per minute.
- **Why do I see tax, and which payment methods are accepted?** Dodo Payments applies tax under the transaction details and local rules, and displays the available payment methods in checkout.
- **Are startup or nonprofit discounts available?** There is no standard program; contact webstractor.com when the public pricing does not fit the use case.
- **Are there extra fees for complex pages?** No. Every supported successful uncached account operation has the same one-credit cost.
- **Do all endpoints and features cost the same?** Yes. Every supported successful uncached API or MCP operation uses one allowance slot or credit, regardless of endpoint or extraction method. Failed requests and cache hits are free.
`,
  '/contact/': `# Contact webstractor.com

> Ask a question or get help evaluating webstractor.com for a specific public URL.

Use the contact form at ${ORIGIN}/contact/. Include a public example URL and describe the Markdown or JSON result you need. Do not send credentials, private URLs, or sensitive data.

For technical details before contacting us, see the [developer documentation](${ORIGIN}/docs/) for \`GET ${API_ORIGIN}/extract\`.
`,
};

// Platform HTML, structured data, and agent-readable Markdown share one
// source of truth so capability promises cannot drift between representations.
for (const platform of platformPageList) {
  pages[`/${platform.slug}/`] = `# ${platform.headline}

> ${platform.description}

## Capabilities

${platform.capabilities.map((capability) => `- **${capability.name}** (${capability.output}): ${capability.description}`).join('\n')}

## Supported inputs

${platform.includes.map((item) => `- ${item}`).join('\n')}

## Boundaries

${platform.limitations.map((item) => `- ${item}`).join('\n')}

Call \`GET ${API_ORIGIN}/extract\` with an ordinary public ${platform.platform} URL in the \`url\` parameter. Choose \`format=markdown\` or \`format=json\`. The public playground at ${ORIGIN}/${platform.slug}/ uses the anonymous allowance without an account and the account credit balance after sign-in.
`;
}

pages['/blog/'] = `# webstractor.com blog

> ${CURRENT_YEAR} guides for extracting public pages, searching the web, and giving AI agents source-linked Markdown or normalized JSON.

${platformArticles.map((article) => `- [${article.headline ?? `How to scrape data from ${article.platform} in ${CURRENT_YEAR}`}](${ORIGIN}/blog/${article.slug}/): ${article.description}`).join('\n')}

The guides cover public extraction, web search, news, images, places, and the hosted MCP server.
`;

for (const article of platformArticles) {
  const headline = article.headline ?? `How to scrape data from ${article.platform} in ${CURRENT_YEAR}`;
  const apiExample = article.apiExample ?? `curl --get '${API_ORIGIN}/extract' \\
  --data-urlencode 'url=${article.exampleUrl}' \\
  --data-urlencode 'format=json'`;
  const integration = isIntegrationArticle(article) ? article : undefined;
  const integrationMarkdown = integration ? `
## Connect Webstractor

MCP endpoint: \`${ORIGIN}/mcp\`

### Prerequisites

${integration.prerequisites.map((item) => `- ${item}`).join('\n')}

### Setup

${integration.steps.map((step, index) => `${index + 1}. **${step.title}.** ${step.body}${step.code ? `\n\n~~~${step.code.language}\n${step.code.code}\n~~~` : ''}`).join('\n\n')}

${integration.sections.map((section) => `## ${section.heading}\n\n${section.paragraphs.join('\n\n')}${section.bullets ? `\n\n${section.bullets.map((item) => `- ${item}`).join('\n')}` : ''}${section.code ? `\n\n~~~${section.code.language}\n${section.code.code}\n~~~` : ''}`).join('\n\n')}

## Frequently asked questions

${integration.faq.map((item) => `### ${item.question}\n\n${item.answer}`).join('\n\n')}

## Official references

${integration.references.map((reference) => `- [${reference.label}](${reference.url})`).join('\n')}
` : '';
  pages[`/blog/${article.slug}/`] = `# ${headline}

> ${article.description}

${article.introduction}

## Available public data

${article.extracts.map((item) => `- ${item}`).join('\n')}

## Boundaries

${article.boundaries.map((item) => `- ${item}`).join('\n')}

${integrationMarkdown}

## Example

\`\`\`
${apiExample}
\`\`\`
`;
}

pages['/alternatives/'] = `# webstractor.com alternatives

> Compare focused extraction and search APIs with broader search, proxy, browser, crawling, and automation providers.

${alternativePages.map((page) => `- [webstractor.com vs. ${page.provider}](${ORIGIN}/alternatives/${page.slug}/): ${page.description}`).join('\n')}

Try the public \`GET ${API_ORIGIN}/extract\` endpoint without an account or API key.
`;

for (const alternative of alternativePages) {
  pages[`/alternatives/${alternative.slug}/`] = `# A focused ${alternative.provider} alternative

> Skip the scraping stack when you already have a public URL and need clean Markdown or normalized JSON.

webstractor.com gives applications and AI agents focused GET endpoints for public-page extraction plus web, news, image, and place search without proxy configuration, browser-session management, crawl jobs, or result polling.

## Where webstractor.com wins

${alternative.chooseExtractor.map((item) => `- ${item}`).join('\n')}

## Where ${alternative.provider} fits

${alternative.providerStrength}

${alternative.chooseProvider.map((item) => `- ${item}`).join('\n')}

## What stays simple

- One GET endpoint
- Raw Markdown or consistent, typed JSON
- Platform-aware extraction across supported sources
- Edge caching; cache hits are not billed

Try the public \`GET ${API_ORIGIN}/extract\` endpoint without an account, API key, SDK, or POST body.
`;
}

export function getSiteMarkdown(pathname: string): string | null {
  const normalized = pathname === '/' ? '/' : `${pathname.replace(/\/+$/, '')}/`;
  return pages[normalized] ?? null;
}
