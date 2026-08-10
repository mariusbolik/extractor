import { parseHTML } from 'linkedom';
import { ExtractionError } from '../errors';
import { fetchPublicPage } from '../fetch';
import { htmlElementToMarkdown, escapeMarkdown } from '../markdown';
import { extractPageMetadataFromDocument } from '../metadata';
import type { ExtractedMedia, ExtractionDependencies, ExtractionResult } from '../types';
import { isWeChatArticleUrl, validateTargetUrl } from '../url';

const MAX_MEDIA = 20;

function clean(value: string | null | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim();
}

function selectedText(document: Document, selectors: string[]): string {
  for (const selector of selectors) {
    const value = clean(document.querySelector(selector)?.textContent);
    if (value && value !== 'Name cleared') return value;
  }
  return '';
}

function publicUrl(value: string | null | undefined, baseUrl: string): string | null {
  if (!value?.trim()) return null;
  try {
    return validateTargetUrl(new URL(value.trim(), baseUrl).toString()).toString();
  } catch {
    return null;
  }
}

function articleId(url: URL): string | null {
  const compact = url.pathname.match(/^\/s\/([A-Za-z0-9_-]{6,128})\/?$/)?.[1];
  if (compact) return compact;
  const signature = url.searchParams.get('sn')?.trim();
  return signature && /^[A-Za-z0-9_-]{6,256}$/.test(signature) ? signature : null;
}

function unixCreateTime(html: string): string | null {
  const value = html.match(/\bcreate_time\s*[:=]\s*(?:["'](\d{10,13})["']|(\d{10,13}))(?:\s*[,;}])/i);
  const raw = value?.[1] ?? value?.[2];
  if (!raw) return null;
  const milliseconds = raw.length === 10 ? Number(raw) * 1_000 : Number(raw);
  return Number.isSafeInteger(milliseconds) && milliseconds > 0
    ? new Date(milliseconds).toISOString()
    : null;
}

function publishedTimeFromText(value: string): string | null {
  const match = clean(value).match(/^(\d{4})\s*(?:年|[-/.])\s*(\d{1,2})\s*(?:月|[-/.])\s*(\d{1,2})(?:日)?(?:\s+(\d{1,2}):(\d{2}))?$/);
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4] ?? 0);
  const minute = Number(match[5] ?? 0);
  const local = new Date(Date.UTC(year, month - 1, day, hour, minute));
  if (
    local.getUTCFullYear() !== year
    || local.getUTCMonth() !== month - 1
    || local.getUTCDate() !== day
    || local.getUTCHours() !== hour
    || local.getUTCMinutes() !== minute
  ) return null;

  // WeChat Official Account article times are presented in China Standard Time.
  return new Date(Date.UTC(year, month - 1, day, hour - 8, minute)).toISOString();
}

function isVerificationPage(html: string, resolvedUrl: string): boolean {
  try {
    const resolved = new URL(resolvedUrl);
    if (resolved.hostname.toLowerCase() === 'mp.weixin.qq.com' && /\/mp\/wappoc_appmsgcaptcha\/?$/i.test(resolved.pathname)) {
      return true;
    }
  } catch {
    // The guarded fetcher always supplies a URL; preserve body detection if it does not.
  }

  const normalized = html.replace(/\s+/g, ' ').trim();
  return /(?:secitptpage\/verify\.html|id=["']js_verify["'])/i.test(html)
    && /环境异常/.test(normalized)
    && /(?:完成验证后即可继续访问|去验证)/.test(normalized);
}

function normalizeArticleContent(root: Element): void {
  root.querySelectorAll('img').forEach((image) => {
    const lazySource = image.getAttribute('data-src');
    if (lazySource) image.setAttribute('src', lazySource);
  });

  root.querySelectorAll('.code-snippet__fix').forEach((snippet) => {
    snippet.querySelectorAll('.code-snippet__line-index').forEach((index) => index.remove());
    const lines = [...snippet.querySelectorAll('code')]
      .map((code) => code.textContent ?? '')
      .filter((line) => !/^[ce]?ounter\(line/i.test(line));
    const code = lines.join('\n').trim() || clean(snippet.textContent);
    if (!code) return;
    const language = snippet.querySelector('pre[data-lang]')?.getAttribute('data-lang')?.trim();
    const pre = root.ownerDocument.createElement('pre');
    const codeElement = root.ownerDocument.createElement('code');
    if (language) codeElement.setAttribute('class', `language-${language}`);
    codeElement.textContent = code;
    pre.appendChild(codeElement);
    snippet.replaceWith(pre);
  });

  root.querySelectorAll('script, style, noscript, template, iframe, .qr_code_pc, .reward_area').forEach((node) => node.remove());
}

function articleMedia(root: Element, baseUrl: string, fallbackAlt: string): ExtractedMedia[] {
  const seen = new Set<string>();
  return [...root.querySelectorAll('img[src], img[data-src]')].flatMap((image) => {
    const url = publicUrl(image.getAttribute('data-src') || image.getAttribute('src'), baseUrl);
    if (!url || seen.has(url)) return [];
    seen.add(url);
    return [{
      type: 'image' as const,
      url,
      ...(clean(image.getAttribute('alt') || image.getAttribute('data-alt')) ? { alt: clean(image.getAttribute('alt') || image.getAttribute('data-alt')) } : fallbackAlt ? { alt: fallbackAlt } : {}),
    }];
  }).slice(0, MAX_MEDIA);
}

/** Extract one ordinary public WeChat Official Account article without browser or session fallback. */
export async function extractWeChatArticle(
  url: URL,
  dependencies: ExtractionDependencies,
): Promise<ExtractionResult> {
  if (!isWeChatArticleUrl(url)) {
    throw new ExtractionError('invalid_url', 'Enter a public WeChat Official Account article URL.', 400);
  }

  const page = await fetchPublicPage(
    url,
    dependencies.fetcher ?? fetch,
    'text/html, application/xhtml+xml;q=0.9',
  );
  const resolvedUrl = new URL(page.url);
  if (resolvedUrl.hostname.toLowerCase() !== 'mp.weixin.qq.com') {
    throw new ExtractionError('upstream_error', 'The WeChat article redirected to an unsupported source.', 502);
  }
  if (isVerificationPage(page.body, page.url)) {
    throw new ExtractionError(
      'source_blocked',
      'The public WeChat article requires verification and cannot be extracted.',
      502,
    );
  }

  const { document } = parseHTML(page.body);
  const article = document.querySelector('#js_content');
  if (!article) {
    throw new ExtractionError('extraction_failed', 'The public WeChat article did not expose readable content.', 422);
  }

  const metadata = extractPageMetadataFromDocument(document as unknown as Document, page.url);
  const title = selectedText(document, ['#activity-name', '#js_text_title', '.rich_media_title']) || metadata.title;
  const author = selectedText(document, [
    '#js_name',
    '.wx_follow_nickname',
    '#profileBt .profile_nickname',
    '.rich_media_meta.rich_media_meta_nickname',
    '.rich_media_meta_nickname',
  ]) || metadata.author;
  const publishedAt = unixCreateTime(page.body)
    ?? publishedTimeFromText(clean(document.querySelector('#publish_time')?.textContent))
    ?? metadata.publishedAt;

  normalizeArticleContent(article);
  const body = htmlElementToMarkdown(article, page.url);
  if (!body) {
    throw new ExtractionError('extraction_failed', 'The public WeChat article did not expose readable content.', 422);
  }

  const articleTitle = title || 'WeChat article';
  return {
    type: 'article',
    url: resolvedUrl.toString(),
    source: 'wechat',
    id: articleId(url),
    title: title || null,
    author: author || null,
    publishedAt,
    content: [`# ${escapeMarkdown(articleTitle)}`, body].join('\n\n'),
    media: articleMedia(article, page.url, articleTitle),
    attributes: {
      ...(author ? { publisher: author } : {}),
      ...(metadata.description ? { description: metadata.description } : {}),
      ...(metadata.language ? { language: metadata.language } : {}),
    },
    method: 'wechat-html',
  };
}
