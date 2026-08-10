import { ExtractionError } from '../errors';
import { fetchPublicPage } from '../fetch';
import { escapeMarkdown, extractMarkdownFromHtml, htmlElementToMarkdown, markdownWordCount } from '../markdown';
import { extractPageMetadataFromDocument, extractPreviewMediaFromDocument } from '../metadata';
import type { ExtractedMedia, ExtractionDependencies, ExtractionResult } from '../types';
import { wikipediaArticleInfo } from '../url';
import { parseHTML } from 'linkedom';

const MIN_ARTICLE_MARKDOWN_LENGTH = 80;

interface WikipediaResponse {
  id?: unknown;
  key?: unknown;
  title?: unknown;
  html?: unknown;
  latest?: { timestamp?: unknown } | null;
  license?: { title?: unknown; url?: unknown } | null;
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function pageId(value: unknown): string | null {
  if (typeof value === 'string' && value.trim()) return value.trim();
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? String(value) : null;
}

function timestamp(value: unknown): string | null {
  const valueText = text(value);
  if (!valueText || !Number.isFinite(Date.parse(valueText))) return null;
  return new Date(valueText).toISOString();
}

function publicUrl(value: unknown): string | null {
  const valueText = text(value);
  if (!valueText) return null;
  try {
    const url = new URL(valueText);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null;
  } catch {
    return null;
  }
}

function endpointFor(language: string, title: string): URL {
  const endpoint = new URL(`https://${language}.wikipedia.org/w/rest.php/v1/`);
  endpoint.pathname = `/w/rest.php/v1/page/${encodeURIComponent(title.replace(/ /g, '_'))}/with_html`;
  return endpoint;
}

function canonicalArticleUrl(language: string, key: string): string {
  const article = new URL(`https://${language}.wikipedia.org/`);
  article.pathname = `/wiki/${key.replace(/ /g, '_')}`;
  return article.toString();
}

interface WikipediaMarkdown {
  author: string | null;
  publishedAt: string | null;
  description: string | null;
  content: string;
  media: ExtractedMedia[];
  language: string | null;
  modifiedAt: string | null;
  wordCount: number;
}

/**
 * The public page representation already contains article-only HTML. Avoid
 * Readability's expensive second article-detection pass for the common,
 * no-focus case, while keeping that generic path for section selection.
 */
function extractWikipediaMarkdown(html: string, pageUrl: string, title: string): WikipediaMarkdown {
  const { document } = parseHTML(html);
  const metadata = extractPageMetadataFromDocument(document as unknown as Document, pageUrl);
  const media = extractPreviewMediaFromDocument(document as unknown as Document, pageUrl, title);
  const root = document.querySelector('main, [role="main"], body');
  if (!root) {
    throw new ExtractionError('extraction_failed', 'Wikipedia did not expose readable article content.', 422);
  }

  // Citations and site-navigation templates account for a disproportionate
  // share of large article payloads but are not part of the readable article.
  root.querySelectorAll(
    'script, style, noscript, template, iframe, nav, [role="navigation"], .mw-references-wrap, ol.references, .reflist, sup.reference, .reference, .navbox, .vertical-navbox, .metadata, .mw-editsection, .noprint',
  ).forEach((node) => node.remove());
  const heading = root.querySelector('h1');
  if (heading?.textContent?.replace(/\s+/g, ' ').trim() === title) heading.remove();

  const body = htmlElementToMarkdown(root, pageUrl);
  if (body.length < MIN_ARTICLE_MARKDOWN_LENGTH) {
    throw new ExtractionError('extraction_failed', 'Wikipedia did not expose readable article content.', 422);
  }
  const content = `# ${escapeMarkdown(title)}\n\n${body}`;

  return {
    author: metadata.author,
    publishedAt: metadata.publishedAt,
    description: metadata.description,
    content,
    media,
    language: metadata.language,
    modifiedAt: metadata.modifiedAt,
    wordCount: markdownWordCount(content),
  };
}

/** Extract a public Wikipedia article through its machine-readable page representation. */
export async function extractWikipediaArticle(
  url: URL,
  dependencies: ExtractionDependencies,
): Promise<ExtractionResult> {
  const articleInfo = wikipediaArticleInfo(url);
  if (!articleInfo) throw new ExtractionError('invalid_url', 'Enter a public Wikipedia article URL.', 400);

  const page = await fetchPublicPage(
    endpointFor(articleInfo.language, articleInfo.title),
    dependencies.fetcher ?? fetch,
    'application/json',
  );

  let response: WikipediaResponse;
  try {
    response = JSON.parse(page.body) as WikipediaResponse;
  } catch {
    throw new ExtractionError('upstream_error', 'Wikipedia returned an invalid public response.', 502);
  }

  const title = text(response.title);
  const key = text(response.key);
  const html = text(response.html);
  if (!title || !key || !html) {
    throw new ExtractionError('extraction_failed', 'Wikipedia did not expose readable article content.', 422);
  }

  const canonicalUrl = canonicalArticleUrl(articleInfo.language, key);
  const extracted = dependencies.focus
    ? extractMarkdownFromHtml(html, canonicalUrl, dependencies.focus)
    : extractWikipediaMarkdown(html, canonicalUrl, title);
  const license = text(response.license?.title);
  const licenseUrl = publicUrl(response.license?.url);
  const modifiedAt = timestamp(response.latest?.timestamp);

  return {
    type: 'article',
    source: 'wikipedia',
    id: pageId(response.id),
    url: canonicalUrl,
    title,
    author: extracted.author,
    publishedAt: extracted.publishedAt,
    content: extracted.content,
    media: extracted.media,
    attributes: {
      ...(extracted.description ? { description: extracted.description } : {}),
      ...(extracted.language ? { language: extracted.language } : {}),
      ...(modifiedAt ? { modifiedAt } : extracted.modifiedAt ? { modifiedAt: extracted.modifiedAt } : {}),
      ...(license ? { license } : {}),
      ...(licenseUrl ? { licenseUrl } : {}),
      wordCount: extracted.wordCount,
    },
    method: 'wikipedia-rest',
  };
}
