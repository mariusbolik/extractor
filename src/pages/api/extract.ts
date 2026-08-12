import type { APIRoute } from 'astro';
import { env } from 'cloudflare:workers';
import {
  ExtractionError,
  extractionRouteJsonResult,
  MAX_PDF_BYTES,
  runPublicExtraction,
  runPublicPdfExtraction,
  toPublicExtractJsonExtractionResult,
  toExtractionError,
  type OutputFormat,
} from '../../features/extraction';

export const prerender = false;

function successHeaders(ttl: number, contentType: string): Headers {
  return new Headers({
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'public, max-age=0, must-revalidate',
    'Cache-Tag': 'webstractor-api',
    'Content-Type': contentType,
    'X-Content-Type-Options': 'nosniff',
    'X-Robots-Tag': 'noindex',
    'X-Webstractor-Cache-TTL': String(ttl),
  });
}

function errorResponse(error: unknown): Response {
  const normalized = toExtractionError(error);
  const headers = new Headers({
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'no-store',
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'X-Robots-Tag': 'noindex',
  });
  if (normalized.retryAfter) headers.set('Retry-After', String(normalized.retryAfter));

  return new Response(
    JSON.stringify({ error: { code: normalized.code, message: normalized.message } }),
    { status: normalized.status, headers },
  );
}

function uploadSuccessHeaders(contentType: string): Headers {
  return new Headers({
    'Access-Control-Allow-Origin': '*',
    'Cache-Control': 'private, no-store',
    'Content-Type': contentType,
    'X-Content-Type-Options': 'nosniff',
    'X-Robots-Tag': 'noindex',
  });
}

function validFormat(value: string): value is OutputFormat {
  return value === 'json' || value === 'markdown';
}

async function readPdfBody(request: Request): Promise<Uint8Array> {
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_PDF_BYTES) {
      await reader.cancel();
      throw new ExtractionError('content_too_large', 'The PDF upload is larger than 5 MB.', 413);
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

export const GET: APIRoute = async ({ request, url }) => {
  const rawUrl = url.searchParams.get('url')?.trim() ?? '';
  const formatValue = url.searchParams.get('format') ?? 'json';
  const focusValue = url.searchParams.get('focus');

  if (!rawUrl) return errorResponse(new ExtractionError('invalid_request', 'The url query parameter is required.', 400));
  if (formatValue !== 'json' && formatValue !== 'markdown') {
    return new Response(
      JSON.stringify({ error: { code: 'invalid_request', message: 'Format must be json or markdown.' } }),
      {
        status: 400,
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'no-store',
          'Content-Type': 'application/json; charset=utf-8',
        },
      },
    );
  }
  const focus = focusValue?.trim();
  if (focusValue !== null && (!focus || focus.length > 80)) {
    return errorResponse(new ExtractionError('invalid_request', 'Focus must be 1 to 80 characters.', 400));
  }

  const format = formatValue as OutputFormat;
  const clientKey = request.headers.get('cf-connecting-ip') || 'local-development';

  try {
    const { result, ttl } = await runPublicExtraction(rawUrl, clientKey, env, { ...(focus ? { focus } : {}) });
    if (format === 'markdown') {
      return new Response(result.content, {
        headers: successHeaders(ttl, 'text/markdown; charset=utf-8'),
      });
    }

    return new Response(JSON.stringify(extractionRouteJsonResult(request, result)), {
      headers: successHeaders(ttl, 'application/json; charset=utf-8'),
    });
  } catch (error) {
    return errorResponse(error);
  }
};

export const POST: APIRoute = async ({ request, url }) => {
  const declaredLength = Number(request.headers.get('content-length') || 0);
  if (declaredLength > MAX_PDF_BYTES + 256 * 1024) {
    return errorResponse(new ExtractionError('content_too_large', 'The PDF upload is larger than 5 MB.', 413));
  }

  const mediaType = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase() ?? '';
  let bytes: Uint8Array;
  let fileName: string | undefined;
  let formFormat: string | undefined;

  try {
    if (mediaType === 'multipart/form-data') {
      if (!declaredLength) {
        throw new ExtractionError('invalid_request', 'Multipart PDF uploads require a Content-Length header.', 400);
      }
      const form = await request.formData();
      const file = form.get('file');
      if (!(file instanceof File)) {
        throw new ExtractionError('invalid_request', 'A PDF file is required in the file form field.', 400);
      }
      const name = file.name.trim();
      if (file.type && file.type !== 'application/pdf' && !name.toLowerCase().endsWith('.pdf')) {
        throw new ExtractionError('unsupported_content_type', 'The uploaded file must be a PDF.', 415);
      }
      if (file.size > MAX_PDF_BYTES) {
        throw new ExtractionError('content_too_large', 'The PDF upload is larger than 5 MB.', 413);
      }
      bytes = new Uint8Array(await file.arrayBuffer());
      fileName = name || undefined;
      const requestedFormat = form.get('format');
      formFormat = typeof requestedFormat === 'string' ? requestedFormat : undefined;
    } else if (mediaType === 'application/pdf') {
      bytes = await readPdfBody(request);
      const requestedName = url.searchParams.get('filename')?.trim();
      fileName = requestedName ? requestedName.slice(0, 240) : undefined;
    } else {
      throw new ExtractionError(
        'unsupported_content_type',
        'Send a multipart/form-data file field or an application/pdf request body.',
        415,
      );
    }
  } catch (error) {
    return errorResponse(error);
  }

  const formatValue = url.searchParams.get('format') ?? formFormat ?? 'json';
  if (!validFormat(formatValue)) {
    return errorResponse(new ExtractionError('invalid_request', 'Format must be json or markdown.', 400));
  }

  const clientKey = request.headers.get('cf-connecting-ip') || 'local-development';
  try {
    const result = await runPublicPdfExtraction(bytes, fileName, clientKey, env);
    if (formatValue === 'markdown') {
      return new Response(result.content, {
        headers: uploadSuccessHeaders('text/markdown; charset=utf-8'),
      });
    }
    return new Response(JSON.stringify(toPublicExtractJsonExtractionResult(result)), {
      headers: uploadSuccessHeaders('application/json; charset=utf-8'),
    });
  } catch (error) {
    return errorResponse(error);
  }
};

export const OPTIONS: APIRoute = () => new Response(null, {
  status: 204,
  headers: {
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Max-Age': '86400',
    'Cache-Control': 'no-store',
  },
});

export const ALL: APIRoute = () => new Response(
  JSON.stringify({ error: { code: 'method_not_allowed', message: 'Use GET or POST https://api.webstractor.com/v1/extract.' } }),
  {
    status: 405,
    headers: {
      Allow: 'GET, POST, OPTIONS',
      'Cache-Control': 'no-store',
      'Content-Type': 'application/json; charset=utf-8',
    },
  },
);
