import { extractText, getDocumentProxy, getMeta } from 'unpdf';
import { ExtractionError } from './errors';
import { markdownWordCount } from './markdown';
import type { ExtractionResult } from './types';

export const MAX_PDF_BYTES = 5 * 1024 * 1024;
export const MAX_PDF_PAGES = 100;
const MAX_PDF_TEXT_BYTES = 2 * 1024 * 1024;
const PDF_PARSE_TIMEOUT_MS = 10_000;
const MAX_PDF_IMAGE_PIXELS = 16_777_216;

export interface PdfExtractionOptions {
  url: string;
  fileName?: string;
}

export function isPdfBytes(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 5) return false;
  // The PDF header may occur after a short binary marker or comment. Bound the
  // scan so arbitrary uploads cannot masquerade as a PDF using trailing text.
  const prefix = new TextDecoder('latin1').decode(bytes.subarray(0, Math.min(bytes.byteLength, 1_024)));
  return prefix.includes('%PDF-');
}

function cleanMetadataText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const cleaned = value.replace(/[\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return cleaned || null;
}

function metadataDate(value: unknown): string | null {
  if (value instanceof Date && !Number.isNaN(value.valueOf())) return value.toISOString();
  if (typeof value !== 'string') return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.valueOf()) ? null : parsed.toISOString();
}

function inferredFileName(url: string): string | null {
  try {
    const segment = new URL(url).pathname.split('/').filter(Boolean).at(-1);
    return segment ? decodeURIComponent(segment).slice(0, 240) : null;
  } catch {
    return null;
  }
}

async function pdfId(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', Uint8Array.from(bytes).buffer);
  const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `pdf:sha256:${hash}`;
}

/** Parse bounded, already-fetched PDF bytes without network access or storage. */
export async function extractPdfBytes(
  bytes: Uint8Array,
  options: PdfExtractionOptions,
): Promise<ExtractionResult> {
  if (bytes.byteLength === 0) {
    throw new ExtractionError('invalid_request', 'The PDF file is empty.', 400);
  }
  if (bytes.byteLength > MAX_PDF_BYTES) {
    throw new ExtractionError('content_too_large', 'The PDF is larger than 5 MB.', 413);
  }
  if (!isPdfBytes(bytes)) {
    throw new ExtractionError('unsupported_content_type', 'The file is not a valid PDF document.', 415);
  }
  // PDF.js may transfer and detach its input buffer. Hash the caller-owned
  // bytes first, then hand the parser an isolated copy.
  const id = await pdfId(bytes);

  let timeout: ReturnType<typeof setTimeout> | undefined;
  let pdf: Awaited<ReturnType<typeof getDocumentProxy>> | undefined;
  let timedOut = false;
  let parse: Promise<ExtractionResult> | undefined;
  try {
    parse = (async () => {
      pdf = await getDocumentProxy(Uint8Array.from(bytes), {
        maxImageSize: MAX_PDF_IMAGE_PIXELS,
        useWorkerFetch: false,
      });
      if (pdf.numPages > MAX_PDF_PAGES) {
        throw new ExtractionError(
          'content_too_large',
          `The PDF has more than ${MAX_PDF_PAGES} pages.`,
          413,
        );
      }

      const [{ text, totalPages }, metadata] = await Promise.all([
        extractText(pdf, { mergePages: true }),
        getMeta(pdf, { parseDates: true }).catch(() => null),
      ]);
      const content = text.replace(/\u0000/g, '').trim();
      if (!content) {
        throw new ExtractionError(
          'extraction_failed',
          'The PDF does not contain extractable text. Image-only PDFs require OCR and are not supported.',
          422,
        );
      }
      if (new TextEncoder().encode(content).byteLength > MAX_PDF_TEXT_BYTES) {
        throw new ExtractionError('content_too_large', 'The extracted PDF text is larger than 2 MB.', 413);
      }

      const info = metadata?.info ?? {};
      const fileName = cleanMetadataText(options.fileName) ?? inferredFileName(options.url);
      const title = cleanMetadataText(info.Title)
        ?? (fileName ? fileName.replace(/\.pdf$/i, '') : null);
      const author = cleanMetadataText(info.Author);
      const publishedAt = metadataDate(info.CreationDate);

      return {
        type: 'document' as const,
        source: 'pdf' as const,
        id,
        url: options.url,
        title,
        author,
        publishedAt,
        content,
        media: [],
        attributes: {
          fileType: 'pdf',
          ...(fileName ? { fileName } : {}),
          pageCount: totalPages,
          wordCount: markdownWordCount(content),
        },
        method: 'pdf-text' as const,
      };
    })();

    const deadline = new Promise<never>((_, reject) => {
      timeout = setTimeout(() => {
        timedOut = true;
        reject(new ExtractionError('timeout', 'The PDF took too long to parse.', 504));
      }, PDF_PARSE_TIMEOUT_MS);
    });
    return await Promise.race([parse, deadline]);
  } catch (error) {
    if (error instanceof ExtractionError) throw error;
    throw new ExtractionError('extraction_failed', 'The PDF could not be parsed.', 422);
  } finally {
    if (timeout) clearTimeout(timeout);
    if (pdf && !timedOut) await pdf.cleanup().catch(() => undefined);
    if (parse && timedOut) {
      void parse.finally(() => pdf?.cleanup()).catch(() => undefined);
    }
  }
}
