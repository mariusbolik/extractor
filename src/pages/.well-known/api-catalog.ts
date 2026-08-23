import type { APIRoute } from 'astro';

export const prerender = false;

const origin = 'https://webstractor.com';
const apiOrigin = 'https://api.webstractor.com/v1';
const links = [
  '</.well-known/api-catalog>; rel="api-catalog"; type="application/linkset+json"',
  '</openapi.json>; rel="service-desc"; type="application/vnd.oai.openapi+json"',
  '</llms-full.txt>; rel="service-doc"; type="text/markdown"',
  '</schemas/extraction-v1.json>; rel="describedby"; type="application/schema+json"',
  '</.well-known/mcp/server-card.json>; rel="describedby"; type="application/json"',
].join(', ');

const catalog = {
  linkset: [
    {
      anchor: `${origin}/.well-known/api-catalog`,
      item: [
        {
          href: `${apiOrigin}/extract`,
          title: 'Public URL and PDF extraction API, including bounded PDF uploads',
          type: 'application/json',
        },
        {
          href: `${apiOrigin}/search`,
          title: 'Public web and PDF-source search API',
          type: 'application/json',
        },
        {
          href: `${apiOrigin}/social/search`,
          title: 'Public social topic-search API with per-platform results',
          type: 'application/json',
        },
        {
          href: `${apiOrigin}/social/trends`,
          title: 'Current public social signals API with per-platform results',
          type: 'application/json',
        },
        {
          href: `${apiOrigin}/github/trends`,
          title: 'Public GitHub repository trend discovery API',
          type: 'application/json',
        },
        {
          href: `${apiOrigin}/models`,
          title: 'Public model, dataset, and hosted-app discovery API',
          type: 'application/json',
        },
        {
          href: `${apiOrigin}/security/advisories`,
          title: 'Reviewed public software security advisory API',
          type: 'application/json',
        },
        {
          href: `${apiOrigin}/autocomplete`,
          title: 'Public search-query autocomplete API',
          type: 'application/json',
        },
        {
          href: `${apiOrigin}/x/users`,
          title: 'Exact X handle lookup API',
          type: 'application/json',
        },
        {
          href: `${apiOrigin}/news`,
          title: 'Public news search API',
          type: 'application/json',
        },
        {
          href: `${apiOrigin}/images`,
          title: 'Public image search API',
          type: 'application/json',
        },
        {
          href: `${apiOrigin}/videos`,
          title: 'Public video search API',
          type: 'application/json',
        },
        {
          href: `${apiOrigin}/hotels`,
          title: 'Public hotel search API',
          type: 'application/json',
        },
        {
          href: `${apiOrigin}/places`,
          title: 'Public place search API',
          type: 'application/json',
        },
        {
          href: `${apiOrigin}/screenshot`,
          title: 'Aggressively cached website screenshot API',
          type: 'image/webp',
        },
        {
          href: `${apiOrigin}/finance`,
          title: 'Public finance API',
          type: 'application/json',
        },
        {
          href: `${apiOrigin}/finance/search`,
          title: 'Public stock-symbol search API',
          type: 'application/json',
        },
        {
          href: `${apiOrigin}/finance/movers`,
          title: 'Public daily market movers API',
          type: 'application/json',
        },
        {
          href: `${origin}/mcp`,
          title: 'Hosted MCP search, extraction, and rich finance chart server',
          type: 'application/json',
        },
        {
          href: `${origin}/auth.md`,
          title: 'Optional Bearer API-key authentication, welcome credits, and prepaid credits',
          type: 'text/markdown',
        },
      ],
      'service-desc': [
        {
          href: `${origin}/openapi.json`,
          title: 'webstractor.com OpenAPI 3.1 specification',
          type: 'application/vnd.oai.openapi+json',
        },
      ],
      'service-doc': [
        {
          href: `${origin}/llms-full.txt`,
          title: 'webstractor.com agent documentation',
          type: 'text/markdown',
        },
      ],
      describedby: [
        {
          href: `${origin}/schemas/extraction-v1.json`,
          title: 'webstractor.com extraction response schema v1',
          type: 'application/schema+json',
        },
        {
          href: `${origin}/.well-known/mcp/server-card.json`,
          title: 'webstractor.com MCP Server Card',
          type: 'application/json',
        },
      ],
    },
  ],
};

function headers(): Headers {
  return new Headers({
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'public, max-age=3600',
    'Content-Type': 'application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"',
    Link: links,
    'X-Content-Type-Options': 'nosniff',
  });
}

export const GET: APIRoute = () => new Response(JSON.stringify(catalog), { headers: headers() });

export const HEAD: APIRoute = () => new Response(null, { headers: headers() });
