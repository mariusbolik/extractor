import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('homepage live result presentation', () => {
  it('places feed items before metadata in the fixed-height JSON preview', () => {
    const source = readFileSync(new URL('../../components/StackedExtractorExamples.astro', import.meta.url), 'utf8');
    expect(source).toContain('function formatJsonResult(payload: unknown)');
    expect(source).toContain('<input type="hidden" name="limit" value="10" />');
    expect(source).toContain('return { title: itemTitle, url: itemUrl, ...itemMetadata }');
    expect(source).toContain('JSON.stringify({ items: visibleItems, schemaVersion, source, type, title, ...metadata }, null, 2)');
    expect(source).toContain('the raw endpoint retains its canonical order');
  });
});
