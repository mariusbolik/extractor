import { describe, expect, it } from 'vitest';
import { CURRENT_YEAR, alternativePages, platformArticles } from './content';
import { isIntegrationArticle } from './generated/types';
import { platformPageList } from './platform-pages';

describe('marketing content', () => {
  it('uses the current UTC year in platform articles', () => {
    expect(CURRENT_YEAR).toBe(new Date().getUTCFullYear());
    for (const article of platformArticles) {
      expect(article.description).toContain(String(CURRENT_YEAR));
      expect(article.keywords.some((keyword) => /AI|RAG|LLM|MCP/i.test(keyword))).toBe(true);
    }
  });

  it('keeps generated route slugs unique', () => {
    expect(new Set(platformArticles.map((article) => article.slug)).size).toBe(platformArticles.length);
    expect(new Set(alternativePages.map((page) => page.slug)).size).toBe(alternativePages.length);
  });

  it('covers every supported platform and the main search and agent use cases', () => {
    expect(platformArticles.length).toBeGreaterThanOrEqual(26);
    for (const platform of platformPageList) {
      expect(platformArticles.some((article) => article.slug === `scrape-${platform.slug}-data`)).toBe(true);
    }
    expect(platformArticles.map((article) => article.slug)).toEqual(expect.arrayContaining([
      'scrape-woocommerce-data',
      'scrape-yahoo-finance-data',
      'web-search-api-for-ai-agents',
      'news-search-api-for-ai-agents',
      'image-search-api-for-ai-agents',
      'place-search-api-for-ai-agents',
      'url-to-markdown-api',
      'webpage-to-json-api',
      'mcp-web-search-server',
    ]));
  });

  it('covers current extraction and AI-search competitors', () => {
    expect(alternativePages.length).toBeGreaterThanOrEqual(13);
    expect(alternativePages.map((page) => page.slug)).toEqual(expect.arrayContaining([
      'context-dev',
      'tavily',
      'exa',
      'jina-ai-reader',
      'bright-data',
      'crawl4ai',
      'scrapegraphai',
    ]));
  });

  it('publishes one search and one fetch guide for each MCP integration', () => {
    const integrations = platformArticles.filter(isIntegrationArticle);
    const searchGuides = integrations.filter((article) => article.integrationType === 'search');
    const fetchGuides = integrations.filter((article) => article.integrationType === 'fetch');
    const platforms = new Set(integrations.map((article) => article.platform));

    expect(integrations).toHaveLength(40);
    expect(searchGuides).toHaveLength(20);
    expect(fetchGuides).toHaveLength(20);
    expect(platforms.size).toBe(20);

    for (const platform of platforms) {
      expect(searchGuides.filter((article) => article.platform === platform)).toHaveLength(1);
      expect(fetchGuides.filter((article) => article.platform === platform)).toHaveLength(1);
    }
  });

  it('keeps integration guides substantial, source-linked, and SEO-distinct', () => {
    const integrations = platformArticles.filter(isIntegrationArticle);
    const uniqueFields = ['headline', 'description', 'introduction', 'quickAnswer'] as const;

    for (const field of uniqueFields) {
      const values = integrations.map((article) => article[field]?.trim().toLowerCase());
      expect(new Set(values).size).toBe(integrations.length);
    }

    for (const article of integrations) {
      const copy = [
        article.headline,
        article.description,
        article.introduction,
        article.quickAnswer,
        ...article.steps.flatMap((step) => [step.title, step.body, step.code?.code]),
        ...article.sections.flatMap((section) => [section.heading, ...section.paragraphs, ...(section.bullets ?? []), section.code?.code]),
        ...article.faq.flatMap((item) => [item.question, item.answer]),
      ].filter(Boolean).join(' ');

      expect(article.description.length).toBeGreaterThanOrEqual(110);
      expect(article.description.length).toBeLessThanOrEqual(170);
      expect(article.steps.length).toBeGreaterThanOrEqual(3);
      expect(article.sections.length).toBeGreaterThanOrEqual(2);
      expect(article.faq.length).toBeGreaterThanOrEqual(3);
      expect(article.references.length).toBeGreaterThanOrEqual(2);
      expect(article.references.every((reference) => reference.url.startsWith('https://'))).toBe(true);
      expect(copy).toContain('https://webstractor.com/mcp');
      expect(copy).toContain(article.integrationType === 'search' ? 'search_web' : 'extract_public_url');
      expect(copy).not.toMatch(/Bing RSS|Brave HTML|Google HTML|Browser Run|Openverse|Wikimedia Commons|Photon|LinkeDOM|Readability/);
    }
  });
});
