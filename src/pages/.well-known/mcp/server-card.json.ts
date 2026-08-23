import type { APIRoute } from 'astro';

export const prerender = true;

const endpoint = 'https://webstractor.com/mcp';
const card = {
  serverInfo: { name: 'webstractor.com', version: '1.16.0' },
  description: 'Discover trending repositories, models, datasets, hosted apps, and reviewed security advisories; search public web and vertical data; or extract supported public pages and feeds as Markdown or normalized JSON.',
  transport: {
    type: 'streamable-http',
    endpoint,
    supportedProtocolVersions: ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05', '2024-10-07'],
  },
  authentication: {
    required: false,
    schemes: [{ type: 'http', scheme: 'bearer', description: 'Optional ext_live_ API key using the account balance; new accounts receive 1,000 welcome credits once.' }],
  },
  capabilities: { tools: true, resources: true, prompts: false },
  resources: [{
    uri: 'ui://webstractor.com/finance/price-chart-v1.html',
    name: 'Market price chart',
    mimeType: 'text/html;profile=mcp-app',
  }],
  tools: [
    {
      name: 'extract_public_url',
      description: 'Extract a supported public URL, including Hacker News pages, Wikipedia articles, or public WeChat Official Account articles, as Markdown or normalized JSON, optionally focused on a requested topic.',
      inputs: ['url', 'format', 'focus'],
    },
    {
      name: 'search_web',
      description: 'Find relevant public webpages and return ordered titles, URLs, and snippets.',
      inputs: ['query', 'format', 'limit', 'language', 'country', 'site'],
    },
    {
      name: 'discover_github_trends',
      description: 'Discover public repositories with current star momentum by window and optional programming language.',
      inputs: ['timeframe', 'programmingLanguage', 'limit', 'format'],
    },
    {
      name: 'discover_models',
      description: 'Discover public models, datasets, and hosted apps by topic and catalog ranking.',
      inputs: ['query', 'type', 'sort', 'limit', 'format'],
    },
    {
      name: 'discover_security_advisories',
      description: 'Discover reviewed software advisories by identifier, ecosystem, severity, and publication window.',
      inputs: ['identifier', 'ecosystem', 'severity', 'timeframe', 'limit', 'format'],
    },
    {
      name: 'get_x_profile',
      description: 'Resolve one exact public X handle.',
      inputs: ['handle', 'format'],
    },
    {
      name: 'search_images',
      description: 'Find openly licensed public images with source and license metadata.',
      inputs: ['query', 'format', 'limit', 'usage', 'orientation'],
    },
    {
      name: 'search_videos',
      description: 'Find relevant or newest public videos with creator, duration, date, description, and thumbnail metadata when available.',
      inputs: ['query', 'format', 'limit', 'language', 'country', 'platform', 'sort', 'creator'],
    },
    {
      name: 'search_places',
      description: 'Resolve named public places and addresses into coordinates and normalized address fields.',
      inputs: ['query', 'format', 'limit', 'language', 'country', 'lat', 'lon', 'type'],
    },
    {
      name: 'search_hotels',
      description: 'Find public hotel listings for a destination and stay dates, with available prices and ratings.',
      inputs: ['query', 'checkIn', 'checkOut', 'format', 'limit', 'adults', 'currency', 'language', 'country'],
    },
    {
      name: 'search_news',
      description: 'Find current public news with locale and recent-timeframe controls.',
      inputs: ['query', 'format', 'limit', 'language', 'country', 'timeframe'],
    },
    {
      name: 'search_stocks',
      description: 'Resolve company names and partial tickers into ordered public equity listings.',
      inputs: ['query', 'instrument', 'format', 'limit'],
    },
    {
      name: 'get_market_movers',
      description: 'Return daily equity gainers, losers, or most-active stocks as an already-ranked typed feed.',
      inputs: ['list', 'format', 'limit'],
    },
    {
      name: 'get_market_data',
      description: 'Retrieve a typed market snapshot and bounded history in the native or requested quote currency, with an inline chart in MCP Apps-capable chats.',
      inputs: ['symbol', 'format', 'timeframe', 'quote'],
    },
  ],
  documentation: 'https://webstractor.com/docs/mcp/',
};

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Cache-Control': 'public, max-age=3600',
  'Content-Type': 'application/json; charset=utf-8',
  'X-Content-Type-Options': 'nosniff',
};

export const GET: APIRoute = () => new Response(JSON.stringify(card), { headers });
export const HEAD: APIRoute = () => new Response(null, { headers });
