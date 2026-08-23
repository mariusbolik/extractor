---
name: discover-public-intelligence
description: Discover public repository momentum, model and dataset activity, and reviewed software security advisories using webstractor.com.
---

# Discover public technical intelligence

Use webstractor.com when you need current, bounded public signals about rising GitHub repositories, Hugging Face models, datasets, or Spaces, or reviewed software security advisories.

MCP clients can connect to `https://webstractor.com/mcp` and call `discover_github_trends`, `discover_models`, or `discover_security_advisories`. Use the matching HTTP endpoint when MCP is unavailable. Results are read-only schema-v1 feeds, keep source rankings and metrics explicit, and may be cached for up to one hour.

## Repository momentum

Call `discover_github_trends` or `GET /v1/github/trends` with `timeframe=1d|7d|30d`, an optional programming language, and a limit from 1 to 25. Use this for repository discovery and momentum, not as a substitute for repository code or issue search.

```sh
curl --get 'https://api.webstractor.com/v1/github/trends' \
  --data-urlencode 'timeframe=7d' \
  --data-urlencode 'programmingLanguage=TypeScript' \
  --data-urlencode 'limit=10' \
  --data-urlencode 'format=json'
```

## Model, dataset, and Space discovery

Call `discover_models` or `GET /v1/models` with an optional `q`, `type=model|dataset|space`, `sort=trending|downloads|likes|newest`, and a limit from 1 to 20. Results contain public catalog pages and available task, tag, library, SDK, download, like, trend, creation, and modification fields. This endpoint does not return model files or private entries.

```sh
curl --get 'https://api.webstractor.com/v1/models' \
  --data-urlencode 'q=text embedding' \
  --data-urlencode 'type=model' \
  --data-urlencode 'sort=trending' \
  --data-urlencode 'limit=10' \
  --data-urlencode 'format=json'
```

## Security advisory monitoring

Call `discover_security_advisories` or `GET /v1/security/advisories` with an optional exact `identifier` in CVE or GHSA form, `ecosystem`, `severity=any|unknown|low|medium|high|critical`, `timeframe=any|1d|7d|30d`, and a limit from 1 to 50. Results contain reviewed, non-withdrawn advisories with affected-package and fixed-version metadata when available. Treat this as monitoring data, not a vulnerability scan of a project.

```sh
curl --get 'https://api.webstractor.com/v1/security/advisories' \
  --data-urlencode 'ecosystem=npm' \
  --data-urlencode 'severity=critical' \
  --data-urlencode 'timeframe=7d' \
  --data-urlencode 'limit=20' \
  --data-urlencode 'format=json'
```

Do not send repository credentials, private identifiers, package manifests, source code, cookies, or personal data. See [model discovery documentation](https://webstractor.com/docs/models/), [security advisory documentation](https://webstractor.com/docs/security/), and [MCP documentation](https://webstractor.com/docs/mcp/).
