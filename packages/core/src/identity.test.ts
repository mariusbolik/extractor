import { describe, expect, it } from 'vitest';
import { stableSearchId } from './identity';

describe('stable search identities', () => {
  it('produces one opaque SHA-256 ID regardless of parameter insertion order', async () => {
    const first = await stableSearchId('web-search', {
      query: 'the white house',
      limit: 10,
      language: 'en-us',
      country: 'us',
    });
    const second = await stableSearchId('web-search', {
      country: 'us',
      language: 'en-us',
      limit: 10,
      query: 'the white house',
    });

    expect(first).toBe(second);
    expect(first).toMatch(/^web-search:sha256:[a-f0-9]{64}$/);
    expect(first).not.toContain('the white house');
  });

  it('changes when a result-shaping search control changes', async () => {
    const base = await stableSearchId('web-search', { query: 'the white house', limit: 10 });
    const limited = await stableSearchId('web-search', { query: 'the white house', limit: 3 });
    const otherVertical = await stableSearchId('news-search', { query: 'the white house', limit: 10 });

    expect(limited).not.toBe(base);
    expect(otherVertical).not.toBe(base);
  });
});
