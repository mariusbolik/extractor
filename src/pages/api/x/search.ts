import type { APIRoute } from 'astro';

export const prerender = false;

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Cache-Control': 'no-store',
  'Content-Type': 'application/json; charset=utf-8',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex',
};

/** Retained only to give older clients a precise migration response. */
export const GET: APIRoute = () => new Response(JSON.stringify({
  error: {
    code: 'unsupported_operation',
    message: 'X keyword post search is unavailable without account authentication. Use /v1/extract with an exact public X post or profile URL.',
  },
}), { status: 410, headers });

export const ALL: APIRoute = () => new Response(JSON.stringify({
  error: {
    code: 'method_not_allowed',
    message: 'X keyword post search is not a supported Webstractor API operation.',
  },
}), { status: 405, headers: { ...headers, Allow: 'GET' } });
