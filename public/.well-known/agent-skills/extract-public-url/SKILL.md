---
name: extract-public-url
description: Extract a public webpage, remote PDF, or uploaded PDF as clean Markdown or normalized JSON using webstractor.com.
---

# Extract a public URL

Use webstractor.com when you need readable content from one public HTTP or HTTPS page.

If the exact page is unknown, use the separate [`search_web`](https://webstractor.com/.well-known/agent-skills/search-web/SKILL.md) skill first and extract only the relevant result URLs.

MCP clients can connect directly to the hosted Streamable HTTP endpoint at `https://webstractor.com/mcp` and call `extract_public_url`. The tool accepts `url`, optional `format` (defaulting to `markdown`), and an optional short `focus` topic. When the user asks for a specific part of a landing page, such as pricing, features, or FAQ, pass that topic as `focus`.

## Request

Call the GET endpoint with an absolute public page or PDF URL:

```sh
curl --get 'https://api.webstractor.com/v1/extract' \
  --data-urlencode 'url=https://example.com/article' \
  --data-urlencode 'focus=pricing' \
  --data-urlencode 'format=markdown'
```

Use `format=markdown` for the extracted body alone or `format=json` for the versioned typed entity plus that Markdown body in its `content` field. JSON is the default. Read the [JSON Schema](https://webstractor.com/schemas/extraction-v1.json) before storing JSON responses.

Always submit the ordinary public page URL a person would open in a browser. Do not send credentials, cookies, authorization tokens, private URLs, or private data.

For a local PDF, send a file of up to 5 MB and 100 pages as multipart data. The upload is parsed in memory, never stored, and never cached. Markdown returns its extracted text directly; JSON includes the same text in `content` alongside metadata. Image-only PDFs require OCR and are not supported.

```sh
curl 'https://api.webstractor.com/v1/extract?format=markdown' \
  --form 'file=@report.pdf;type=application/pdf'
```

Exact public LinkedIn `/in/` and `/company/` URLs can return profile details and recent public activity exposed on the same page. If the exact profile URL is unknown, use `search_web` first and then extract a matching public URL. Do not attempt native LinkedIn people or company search and never send LinkedIn cookies or credentials.

Exact public WeChat Official Account article URLs on `mp.weixin.qq.com/s/...` can return one article with exposed title, account name, publication time, body, code blocks, and inline image references. Do not submit account pages, search, albums, drafts, comments, media-download URLs, or articles that require verification or authentication.

Public article URLs on language Wikipedia sites can return one article with canonical title, visible article content, available revision time, and license information. Submit the normal `/wiki/...` article URL, not search results, edit or history views, special pages, talk pages, or account pages.

Public Hacker News story, profile, listing, and story-search URLs can return semantic posts, profiles, or feeds with at most 30 stories. Story results preserve discussion URLs, submitted-page URLs, scores, comment counts, dates, and self-post text when available. Do not request comment searches or expect comment bodies.

Public Mastodon account and hashtag URLs can return bounded newest-first post feeds from compatible instances. Public Discourse community roots and topic-listing URLs can return bounded topic feeds, while public Substack publication roots and archives can return bounded article feeds. Discourse replies and comment bodies, Substack subscriber data and comments, and paywalled article bodies are not available.

For paid cache misses, send the API key only as `Authorization: Bearer ext_live_…`. Omit the header to use the free anonymous allowance. Identical cache hits are free.

## Limits

- 60 uncached requests per client per 60 seconds
- 10 successful uncached operations per anonymous IP per UTC day
- Public HTTP and HTTPS URLs only
- Maximum URL length: 2,048 characters
- Maximum extracted result size: 2 MB
- PDF upload size: 5 MB; maximum pages: 100

See [MCP documentation](https://webstractor.com/docs/mcp/) for client configuration and [developer documentation](https://webstractor.com/docs/) for response fields, supported sources, caching, and errors.
