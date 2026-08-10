import { describe, expect, it, vi } from 'vitest';
import { extractUrl } from '../extract';
import { toPublicExtractionResult } from '../types';

const wikipediaArticle = {
  id: 1208,
  key: 'Alan_Turing',
  title: 'Alan Turing',
  latest: { id: 1367960944, timestamp: '2026-08-06T05:56:14Z' },
  license: {
    title: 'Creative Commons Attribution-ShareAlike 4.0 International',
    url: 'https://creativecommons.org/licenses/by-sa/4.0/deed.en',
  },
  html: `<!doctype html><html lang="en"><head>
    <title>Alan Turing</title>
    <meta name="description" content="English mathematician and computer scientist.">
    </head><body><main>
    <h1>Alan Turing</h1>
    <p>Alan Mathison Turing was an English mathematician, computer scientist, logician, cryptanalyst, philosopher and theoretical biologist.</p>
    <p>He was highly influential in the development of theoretical computer science, providing a formalisation of the concepts of computation and algorithm.</p>
    <nav>Contents and site navigation should not be part of extracted article text.</nav>
    <sup class="reference">[1]</sup><div class="mw-references-wrap">Citation list should not be part of extracted article text.</div>
    <table class="navbox"><tbody><tr><td>Related navigation should not be part of extracted article text.</td></tr></tbody></table>
    <section id="early-life"><h2>Early life</h2>
    <p>Turing was born in London and studied mathematics before making foundational contributions to computer science and cryptanalysis.</p></section>
    </main></body></html>`,
};

describe('Wikipedia adapter', () => {
  it('returns a canonical, schema-v1 article from a public machine-readable page response', async () => {
    const fetcherMock = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(JSON.stringify(wikipediaArticle), {
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    }));
    const fetcher = fetcherMock as unknown as typeof fetch;
    const renderPageHtml = vi.fn();

    const result = await extractUrl('https://en.m.wikipedia.org/wiki/Alan_Turing?oldformat=true', {
      fetcher,
      renderPageHtml,
      allowBrowser: async () => true,
    });
    const publicResult = toPublicExtractionResult(result);

    expect(result).toMatchObject({
      type: 'article',
      source: 'wikipedia',
      id: '1208',
      url: 'https://en.wikipedia.org/wiki/Alan_Turing',
      title: 'Alan Turing',
      author: null,
      publishedAt: null,
      method: 'wikipedia-rest',
      attributes: {
        description: 'English mathematician and computer scientist.',
        language: 'en',
        modifiedAt: '2026-08-06T05:56:14.000Z',
        license: 'Creative Commons Attribution-ShareAlike 4.0 International',
        licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/deed.en',
        wordCount: expect.any(Number),
      },
    });
    expect(result.content).toContain('Alan Mathison Turing was an English mathematician');
    expect(result.content).toMatch(/^# Alan Turing$/m);
    expect(result.content.match(/^# Alan Turing$/gm)).toHaveLength(1);
    expect(result.content).not.toContain('Contents and site navigation');
    expect(result.content).not.toContain('Citation list should not');
    expect(result.content).not.toContain('Related navigation should not');
    expect(publicResult).toMatchObject({ schemaVersion: 1, type: 'article', source: 'wikipedia' });
    expect(publicResult).not.toHaveProperty('method');
    expect(fetcherMock).toHaveBeenCalledTimes(1);
    const call = fetcherMock.mock.calls[0];
    expect(call).toBeDefined();
    expect(call?.[0].toString()).toBe('https://en.wikipedia.org/w/rest.php/v1/page/Alan_Turing/with_html');
    expect(call?.[1]).toMatchObject({ method: 'GET', headers: expect.objectContaining({ Accept: 'application/json' }) });
    expect(renderPageHtml).not.toHaveBeenCalled();
  });

  it('keeps the existing focus parser for a requested article section', async () => {
    const result = await extractUrl('https://en.wikipedia.org/wiki/Alan_Turing', {
      fetcher: vi.fn(async () => new Response(JSON.stringify(wikipediaArticle), {
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
      })) as unknown as typeof fetch,
      focus: 'early life',
    });

    expect(result.content).toContain('Early life');
    expect(result.content).toContain('Turing was born in London');
    expect(result.content).not.toContain('Alan Mathison Turing was an English mathematician');
  });

  it('does not launch Browser Run when the public page response is malformed', async () => {
    const renderPageHtml = vi.fn();
    await expect(extractUrl('https://en.wikipedia.org/wiki/Alan_Turing', {
      fetcher: vi.fn(async () => new Response('{not valid JSON', {
        headers: { 'Content-Type': 'application/json' },
      })) as unknown as typeof fetch,
      renderPageHtml,
      allowBrowser: async () => true,
    })).rejects.toMatchObject({ code: 'upstream_error', status: 502 });
    expect(renderPageHtml).not.toHaveBeenCalled();
  });
});
