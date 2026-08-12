import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import {
  parseScreenshotOptions,
  runPublicScreenshot,
  screenshotEtag,
  screenshotErrorResponse,
  screenshotSuccessResponse,
} from '../../features/extraction';

export const prerender = false;

function methodNotAllowed(): Response {
  return new Response(JSON.stringify({
    error: { code: 'invalid_request', message: 'Use GET /v1/screenshot.' },
  }), {
    status: 405,
    headers: {
      'Access-Control-Allow-Origin': '*',
      Allow: 'GET, OPTIONS',
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export const GET: APIRoute = async ({ request, url }) => {
  try {
    const options = parseScreenshotOptions(url);
    const clientKey = request.headers.get('cf-connecting-ip') || 'local-development';
    const bytes = await runPublicScreenshot(options, clientKey, env);
    const response = screenshotSuccessResponse(bytes, options.format);
    response.headers.set('ETag', await screenshotEtag(bytes));
    return response;
  } catch (error) {
    return screenshotErrorResponse(error);
  }
};

export const HEAD: APIRoute = () => methodNotAllowed();
export const POST: APIRoute = () => methodNotAllowed();
export const PUT: APIRoute = () => methodNotAllowed();
export const PATCH: APIRoute = () => methodNotAllowed();
export const DELETE: APIRoute = () => methodNotAllowed();

export const OPTIONS: APIRoute = () => new Response(null, {
  status: 204,
  headers: {
    'Access-Control-Allow-Headers': 'Authorization',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Max-Age': '86400',
    'Cache-Control': 'public, max-age=86400',
    Vary: 'Access-Control-Request-Headers, Access-Control-Request-Method, Origin',
    'X-Content-Type-Options': 'nosniff',
  },
});
