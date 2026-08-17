import { describe, expect, it, vi } from 'vitest';
import { autocompleteSearch } from './autocomplete';
import { ExtractionResponseSchema } from './schema';
import { toPublicExtractionResult } from './types';

function jsonResponse(body: unknown, contentType = 'text/javascript; charset=UTF-8'): Response {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    headers: { 'Content-Type': contentType },
  });
}

describe('search autocomplete', () => {
  it('returns one ordered, provider-neutral schema-v1 feed from an anonymous fixed GET', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      const url = new URL(String(input));
      expect(url.origin + url.pathname).toBe('https://suggestqueries.google.com/complete/search');
      expect(url.searchParams.get('client')).toBe('firefox');
      expect(url.searchParams.get('q')).toBe('python');
      expect(url.searchParams.has('ds')).toBe(false);
      expect(url.searchParams.get('hl')).toBe('de-DE');
      expect(url.searchParams.get('gl')).toBe('de');
      expect(url.searchParams.get('ie')).toBe('utf-8');
      expect(url.searchParams.get('oe')).toBe('utf-8');
      expect(url.searchParams.get('safe')).toBe('active');
      expect(init?.method).toBe('GET');
      expect(new Headers(init?.headers).has('Cookie')).toBe(false);
      expect(new Headers(init?.headers).has('Authorization')).toBe(false);
      return jsonResponse([
        'python',
        ['python', 'python lernen', 'python lernen', '', 42, 'python online'],
      ]);
    });

    const result = toPublicExtractionResult(await autocompleteSearch('  python ', {
      fetcher,
      limit: 2,
      language: 'de-de',
      country: 'de',
      resultUrl: 'https://webstractor.com/api/autocomplete?q=python&language=de-DE&country=DE&format=json',
    }));

    expect(ExtractionResponseSchema.parse(result)).toEqual(result);
    expect(result).toMatchObject({
      schemaVersion: 1,
      type: 'feed',
      source: 'autocomplete',
      attributes: {
        feedType: 'autocomplete',
        autocompleteType: 'web',
        query: 'python',
        language: 'de-DE',
        country: 'DE',
        resultCount: 2,
      },
    });
    expect(result.items?.map((item) => item.title)).toEqual(['python', 'python lernen']);
    expect(result.items?.[1]?.url).toBe('https://api.webstractor.com/v1/search?q=python+lernen&language=de-DE&country=DE');
    expect(result.content).toContain('[python lernen](https://api.webstractor.com/v1/search?');
    expect(result).not.toHaveProperty('method');
    expect(JSON.stringify(result)).not.toMatch(/suggestqueries|google|firefox|gws-wiz|complete\/s/i);
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it('requests shopping suggestions and links them to web search', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      const url = new URL(String(input));
      expect(url.origin + url.pathname).toBe('https://suggestqueries.google.com/complete/search');
      expect(url.searchParams.get('ds')).toBe('sh');
      expect(url.searchParams.get('q')).toBe('iphone');
      expect(new Headers(init?.headers).has('Cookie')).toBe(false);
      return jsonResponse([
        'iphone',
        [
          'iphone 17',
          'iphone ziehl-abegg fb050-vdk.4i.v4piphone ziehl-abegg fb050-vdk.4i.v4p',
          'iphone 16',
        ],
      ]);
    });

    const result = toPublicExtractionResult(await autocompleteSearch('iphone', {
      fetcher,
      type: 'shopping',
      limit: 3,
    }));

    expect(ExtractionResponseSchema.parse(result)).toEqual(result);
    expect(result.attributes).toMatchObject({ autocompleteType: 'shopping', resultCount: 3 });
    expect(result.items?.map((item) => item.title)).toEqual([
      'iphone 17',
      'iphone ziehl-abegg fb050-vdk.4i.v4p',
      'iphone 16',
    ]);
    expect(result.items?.[0]?.url).toBe('https://api.webstractor.com/v1/search?q=iphone+17');
    expect(JSON.stringify(result)).not.toMatch(/suggestqueries|google|ds=sh/i);
  });

  it('routes videos, news, and images to their matching search contracts', async () => {
    const calls: string[] = [];
    const fetcher = vi.fn<typeof fetch>(async (input) => {
      const url = new URL(String(input));
      calls.push(`${url.searchParams.get('ds')}:${url.searchParams.get('q')}`);
      return jsonResponse([url.searchParams.get('q'), [`${url.searchParams.get('q')} one`]]);
    });

    const videos = toPublicExtractionResult(await autocompleteSearch('taylor', { fetcher, type: 'videos' }));
    const news = toPublicExtractionResult(await autocompleteSearch('ukraine', { fetcher, type: 'news' }));
    const images = toPublicExtractionResult(await autocompleteSearch('coral', { fetcher, type: 'images' }));

    expect(calls).toEqual(['yt:taylor', 'n:ukraine', 'i:coral']);
    expect(videos.items?.[0]?.url).toBe('https://api.webstractor.com/v1/videos?q=taylor+one');
    expect(news.items?.[0]?.url).toBe('https://api.webstractor.com/v1/news?q=ukraine+one');
    expect(images.items?.[0]?.url).toBe('https://api.webstractor.com/v1/images?q=coral+one');
    expect(videos.attributes.autocompleteType).toBe('videos');
  });

  it('treats maps as places and parses the local suggestion representation', async () => {
    const fetcher = vi.fn<typeof fetch>(async (input, init) => {
      const url = new URL(String(input));
      expect(url.origin + url.pathname).toBe('https://www.google.com/complete/s');
      expect(url.searchParams.get('client')).toBe('gws-wiz-local');
      expect(url.searchParams.get('q')).toBe('pizza berlin');
      expect(url.searchParams.get('xssi')).toBe('t');
      expect(new Headers(init?.headers).has('Cookie')).toBe(false);
      return jsonResponse(
        `)]}'\n[[["pizza berlin<b>er platz</b>",0,[512]],["pizza berlin",0,[512]]],{}]`,
        'application/json; charset=UTF-8',
      );
    });

    const result = toPublicExtractionResult(await autocompleteSearch('pizza berlin', {
      fetcher,
      type: 'maps',
    }));

    expect(result.attributes.autocompleteType).toBe('places');
    expect(result.items?.map((item) => item.title)).toEqual(['pizza berliner platz', 'pizza berlin']);
    expect(result.items?.[0]?.url).toBe('https://api.webstractor.com/v1/places?q=pizza+berliner+platz');
    expect(JSON.stringify(result)).not.toMatch(/gws-wiz|complete\/s|google/i);
  });

  it('reuses flight location matches for travel suggestions', async () => {
    const fetcher = vi.fn<typeof fetch>(async (_input, init) => {
      if (init?.method === 'GET' || !init?.method) {
        return new Response('<script>window.WIZ_global_data={"FdrFJe":"session","cfb2h":"build"}</script>', {
          headers: { 'Content-Type': 'text/html' },
        });
      }
      const payload = [[
        [3, 'Berlin', 'Berlin', 'Capital of Germany', '/m/0156q'],
        [[1, 'Berlin Brandenburg Airport', 'Berlin', null, '/m/0156q', 'BER'], '18 km'],
      ]];
      return new Response(
        `)]}'\n\n120\n${JSON.stringify([['wrb.fr', 'H028ib', JSON.stringify(payload)]])}`,
        { headers: { 'Content-Type': 'application/json' } },
      );
    });

    const result = toPublicExtractionResult(await autocompleteSearch('ber', {
      fetcher,
      type: 'travel',
      limit: 2,
    }));

    expect(result.attributes.autocompleteType).toBe('travel');
    expect(result.items?.map((item) => item.title)).toEqual(['Berlin', 'Berlin Brandenburg Airport (BER)']);
    expect(result.items?.[1]?.url).toBe(
      'https://api.webstractor.com/v1/flights/autocomplete?q=Berlin+Brandenburg+Airport+%28BER%29',
    );
    expect(JSON.stringify(result)).not.toMatch(/FlightsFrontend|google\.com\/travel/i);
  });

  it('rejects malformed responses, invalid limits, and unknown types', async () => {
    await expect(autocompleteSearch('python', {
      fetcher: async () => jsonResponse({}),
    })).rejects.toMatchObject({ code: 'upstream_error', status: 502 });
    await expect(autocompleteSearch('python', { limit: 11 })).rejects.toMatchObject({
      code: 'invalid_request', status: 400,
    });
    await expect(autocompleteSearch('python', { type: 'recipes' as 'web' })).rejects.toMatchObject({
      code: 'invalid_request', status: 400,
    });
  });
});
