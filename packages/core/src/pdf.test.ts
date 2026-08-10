import { describe, expect, it, vi } from 'vitest';
import { extractUrl } from './extract';
import { extractPdfBytes, MAX_PDF_BYTES } from './pdf';
import { ExtractionResponseSchema } from './schema';
import { toPublicExtractionResult, toPublicJsonExtractionResult } from './types';

function pdfFixture(text: string): Uint8Array {
  const stream = `BT\n/F1 18 Tf\n72 720 Td\n(${text.replace(/[()\\]/g, '\\$&')}) Tj\nET`;
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>\nendobj',
    `4 0 obj\n<< /Length ${new TextEncoder().encode(stream).byteLength} >>\nstream\n${stream}\nendstream\nendobj`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj',
  ];
  let source = '%PDF-1.4\n';
  const offsets = [0];
  for (const object of objects) {
    offsets.push(new TextEncoder().encode(source).byteLength);
    source += `${object}\n`;
  }
  const xrefOffset = new TextEncoder().encode(source).byteLength;
  source += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  source += offsets.slice(1).map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  source += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return new TextEncoder().encode(source);
}

describe('PDF extraction', () => {
  it('extracts bounded text and exposes schema-safe metadata', async () => {
    const result = toPublicExtractionResult(await extractPdfBytes(
      pdfFixture('Webstractor reads portable PDF text.'),
      { url: 'https://example.com/guide.pdf', fileName: 'guide.pdf' },
    ));

    expect(ExtractionResponseSchema.parse(result)).toEqual(result);
    expect(result).toMatchObject({
      schemaVersion: 1,
      type: 'document',
      source: 'pdf',
      title: 'guide',
      attributes: { fileType: 'pdf', fileName: 'guide.pdf', pageCount: 1 },
    });
    expect(result.id).toMatch(/^pdf:sha256:[a-f0-9]{64}$/);
    expect(result.content).toContain('Webstractor reads portable PDF text.');
    expect(toPublicJsonExtractionResult(result)).not.toHaveProperty('content');
  });

  it('detects a remote PDF from its bytes without Browser Rendering', async () => {
    const renderPageHtml = vi.fn(async () => '<html>not used</html>');
    const result = await extractUrl('https://example.com/download?id=guide', {
      fetcher: vi.fn(async () => new Response(Uint8Array.from(pdfFixture('Remote PDF body text.')).buffer, {
        headers: { 'Content-Type': 'application/octet-stream' },
      })),
      renderPageHtml,
    });

    expect(result).toMatchObject({ source: 'pdf', method: 'pdf-text' });
    expect(result.content).toContain('Remote PDF body text.');
    expect(renderPageHtml).not.toHaveBeenCalled();
  });

  it('rejects non-PDF and oversized uploads before parsing', async () => {
    await expect(extractPdfBytes(new TextEncoder().encode('not a pdf'), {
      url: 'https://webstractor.com/api/extract',
    })).rejects.toMatchObject({ code: 'unsupported_content_type', status: 415 });
    await expect(extractPdfBytes(new Uint8Array(MAX_PDF_BYTES + 1), {
      url: 'https://webstractor.com/api/extract',
    })).rejects.toMatchObject({ code: 'content_too_large', status: 413 });
  });
});
