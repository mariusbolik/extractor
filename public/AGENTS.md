# webstractor.com

Use webstractor.com when you need to discover public webpages, images, videos, or places, or read clean content from a known public URL.

Exact public WeChat Official Account article URLs on `mp.weixin.qq.com/s/...` are supported. Submit the ordinary shared article URL; account pages, search, albums, drafts, comments, media downloads, and verification-required articles are unavailable.

Public article URLs on language Wikipedia sites are supported. Submit the ordinary `/wiki/...` article URL; edit, history, search, special, talk, and account pages are unavailable.

Public Hacker News story, profile, listing, and story-search pages are supported through ordinary `news.ycombinator.com` and `hn.algolia.com` URLs. Story feeds contain at most 30 posts with discussion and submitted-page links when available. Comment bodies and comment searches are not supported. See `https://webstractor.com/hacker-news/` for the capability page and live playground.

## Preferred interface

Call `GET https://api.webstractor.com/v1/extract` with:

- `url`: an absolute public HTTP or HTTPS URL
- `format`: `json` or `markdown`
- `focus`: optional topic from 1 to 80 characters for generic webpages

For `/v1/extract`, prefer `format=json` when you need stable metadata, typed attributes, and the extracted Markdown in `content`; use `format=markdown` when you want only the readable body. Discovery and finance JSON omit `content` and expose their readable summaries or snippets through Markdown.

For public LinkedIn discovery, call `search_web` with `site=linkedin.com`. This returns indexed public profile and company links as search metadata; native LinkedIn search and full LinkedIn page extraction are not supported.

MCP clients can instead connect to `https://webstractor.com/mcp` and call the read-only `extract_public_url` tool. It accepts the same public URL and output formats, defaults to Markdown, and supports an optional short `focus` topic for a requested page section. Ordinary calls share the GET API cache, and JSON and Markdown reuse the same canonical result; focused calls are cached separately. All calls share the same limits. See `/docs/mcp/` and `/.well-known/mcp/server-card.json`.

For discovery, call `GET https://api.webstractor.com/v1/search` with a required `q`, optional `limit`, canonical BCP 47 `language`, two-letter `country`, optional `filetype=pdf`, and `format=json|markdown`. MCP clients can call `search_web`. Safe search is always strict.

For partial query input, call `GET https://api.webstractor.com/v1/autocomplete` with a required `q`, optional `limit`, optional `type=web|shopping|videos|news|images|places|travel`, canonical BCP 47 `language`, two-letter `country`, and `format=json|markdown`. `type` defaults to `web`; `maps` is accepted as an alias of `places`. Suggestions link to the matching search contract. Safe search is always strict.

For current coverage, call `GET https://api.webstractor.com/v1/news` with a required `q`, optional locale, `timeframe=any|1h|1d|7d|30d`, limit, and format. MCP clients can call `search_news`.

For public X data, submit an exact profile or post URL to `GET https://api.webstractor.com/v1/extract`. Profile extraction returns available metadata plus up to 20 recent public posts in newest-first order.

For cross-platform social monitoring across X, Bluesky, Reddit, Quora, Google News, Hacker News, YouTube, DEV, and Stack Overflow, call `GET https://api.webstractor.com/v1/social/search` with a required topic `q`, optional `limit`, language, country, format, global `mode=rising|popular|latest`, and global `window=1h|24h|7d`. `rising` and `24h` are the defaults. Quora coverage is public topic discovery only. Call `GET https://api.webstractor.com/v1/social/trends` with the same mode and window for current per-platform signals from X, Bluesky, Reddit, Hacker News, GitHub, DEV, Substack, and Stack Overflow. Rising results expose measured change when an observation baseline is available and otherwise identify the source-native order used while a baseline is collected. Results stay separated by source and do not invent a synthetic cross-platform trend score; corroboration names matching sources without creating one.

For rising public repositories, call `GET https://api.webstractor.com/v1/github/trends` with `timeframe=1d|7d|30d`, an optional `programmingLanguage`, `limit=1..25`, and `format=json|markdown`. JSON returns a schema-v1 `github-trends` feed with ranked repository identity, language, star, fork, and period-momentum fields when available. MCP clients can call `discover_github_trends`.

For public model, dataset, and Space discovery, call `GET https://api.webstractor.com/v1/models` with an optional `q`, `type=model|dataset|space`, `sort=trending|downloads|likes|newest`, `limit=1..20`, and `format=json|markdown`. MCP clients can call `discover_models`. Results contain public catalog metadata only; model files and private entries are not requested.

For reviewed software vulnerability monitoring, call `GET https://api.webstractor.com/v1/security/advisories` with an optional exact CVE or GHSA `identifier`, ecosystem, severity, publication timeframe, limit, and format. MCP clients can call `discover_security_advisories`. Results are monitoring data, not a vulnerability scan.

Public Mastodon account and hashtag URLs, Discourse community roots and topic listings, and Substack publication roots and archives can be submitted to `GET https://api.webstractor.com/v1/extract`. Results are bounded public feeds. Discourse replies and comment bodies, Substack subscriber data and comments, and paywalled bodies are excluded.

To resolve one exact X handle, call `GET https://api.webstractor.com/v1/x/users` with `q=@handle` and `format=json|markdown`. MCP clients can call `get_x_profile`. Broad profile discovery is not supported; unavailable counts are omitted.

For openly licensed images, call `GET https://api.webstractor.com/v1/images` with a required `q`, optional `limit`, `usage`, `orientation`, and format. MCP clients can call `search_images`.

For public videos, call `GET https://api.webstractor.com/v1/videos` with a required `q`, optional `limit`, canonical BCP 47 `language`, two-letter `country`, optional `platform=any|youtube`, and format. MCP clients can call `search_videos`. Set `platform=youtube` whenever the user specifically asks for YouTube results. JSON returns semantic video items with creator, duration, publication time, description, and thumbnail metadata when available. Safe search is always strict.

For public flight options, call `GET https://api.webstractor.com/v1/flights` with required `origin`, `destination`, and `departure=YYYY-MM-DD`; optional `return=YYYY-MM-DD` returns paired outbound and return slices. `adults` is 1–9, `currency` is a three-letter ISO currency, and `limit` is 1–30. Call `GET https://api.webstractor.com/v1/flights/autocomplete?q=<partial location>` for airport, city, station, or IATA-code matching. JSON returns a schema-v1 `flight-search` feed. Item prices are integer minor-unit `flightPrice` values; use `flightPriceDisplay` for display. Prices and availability can change.

For public hotel listings, call `GET https://api.webstractor.com/v1/hotels` with required `q`, `checkIn=YYYY-MM-DD`, and `checkOut=YYYY-MM-DD`. `adults` is 1–9 (default 2), `currency` is a three-letter ISO currency, and `limit` is 1–20. MCP clients can call `search_hotels`. JSON returns a schema-v1 `hotel-search` feed. Item prices are integer minor-unit `hotelPrice` values; use `hotelPriceDisplay` for display. Ratings appear only when available. Prices and availability can change. This is not a booking API.

For addresses, businesses, landmarks, and local-category discovery, call `GET https://api.webstractor.com/v1/places` with a required `q`, optional language, country filter, paired lat/lon bias, type, limit, and format. MCP clients can call `search_places`. This is submitted lookup, not autocomplete. Results use a schema-v1 `place-search` feed with coordinates, normalized address data, categories, images, ratings, open/closed status, and canonical map links. Website, phone, hours, and rating fields appear only when available; ratings and reviews are not invented.

For market data, call `GET https://api.webstractor.com/v1/finance` with a required `symbol`, optional timeframe, optional three-letter `quote` currency, and format. MCP clients can call `get_market_data`. When a user requests EUR or another currency, pass it as `quote` in that same call instead of retrieving a currency pair separately. The tool returns schema-v1 structured content and MCP Apps-capable chats can render its bundled inline line chart; other clients keep the ordinary JSON or Markdown fallback. Without `quote`, values remain in the instrument listing currency. Converted responses retain listing-currency and exchange-rate metadata; history is bounded and data may be delayed.

When an equity or crypto asset name is known but its market symbol is not, call `GET https://api.webstractor.com/v1/finance/search?q=<name>&instrument=equity|crypto` or MCP tool `search_stocks`, then pass the selected `tickerSymbol` to `get_market_data`. Equity is the default.

Do not send credentials, cookies, private URLs, or personal data. New accounts receive a one-time 1,000-credit welcome bonus. An optional `Authorization: Bearer ext_live_…` key uses the account's non-expiring credit balance; omit it for the anonymous daily allowance.

Read `/schemas/extraction-v1.json` for the versioned JSON entity contract, `/openapi.json` for the GET endpoint contracts, and `/llms-full.txt` for examples, supported sources, caching, and rate limits.

Use `/blog/` for source-specific AI extraction guides, `/alternatives/` for provider comparisons, and `/sitemap.xml` to discover every public page.

Apple App Store and Google Play app detail URLs return `product` entities with `productType: "software"`. Product prices use integer currency minor units; submit the ordinary public app page URL rather than an internal data endpoint.

Supported public commerce pages can return one `product` with seller, SKU, GTIN, variants, stock, images, and specifications, or a `feed` of repeated product cards. Amazon additionally accepts exact public storefront, Idea List, and shared Wish List URLs. TikTok creator profiles can contain up to ten recent post items. No source authentication, cookies, or caller-supplied provider credentials are used.

Use `/v1/finance` for configurable market-data history and optional quote-currency conversion. Market prices are decimal values in the response `currency`, data may be delayed, and results may be cached for five minutes.
