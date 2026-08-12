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

  it('offers an accessible, bounded autocomplete preview for web search', () => {
    const source = readFileSync(new URL('../../components/StackedExtractorExamples.astro', import.meta.url), 'utf8');
    expect(source).toContain('role="combobox" aria-autocomplete="list"');
    expect(source).toContain('role="listbox" aria-label="Suggested web searches"');
    expect(source).toContain('data-search-mode="autocomplete"');
    expect(source).toContain("autocomplete: { action: '/api/autocomplete', docs: '/docs/autocomplete/'");
    expect(source).toContain("new URL('/api/autocomplete', window.location.origin)");
    expect(source).toContain("endpoint.searchParams.set('limit', '5')");
    expect(source).toContain("event.key === 'ArrowDown'");
    expect(source).toContain("event.key === 'Escape'");
    expect(source).toContain('closeAutocomplete({ abort: true });');
  });

  it('offers public X post and profile search modes', () => {
    const source = readFileSync(new URL('../../components/StackedExtractorExamples.astro', import.meta.url), 'utf8');
    expect(source).toContain('data-search-mode="x"');
    expect(source).toContain('data-search-mode="x-users"');
    expect(source).toContain("x: { action: '/api/x/search', docs: '/docs/x-search/'");
    expect(source).toContain("'x-users': { action: '/api/x/users', docs: '/docs/x-search/'");
  });
});
