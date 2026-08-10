import { describe, expect, it, vi } from 'vitest';
import { extractUrl } from '../extract';
import { toPublicExtractionResult } from '../types';

function fetcher(body: string, status = 200): typeof fetch {
  return vi.fn(async () => new Response(body, {
    status,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  })) as unknown as typeof fetch;
}

const articleHtml = `<!doctype html><html lang="zh-CN"><head>
  <meta property="og:description" content="A detailed public WeChat article summary.">
  <script>var create_time = "1711291080";</script>
  </head><body>
  <h1 id="activity-name">A public WeChat article</h1>
  <a id="js_name">Example Official Account</a>
  <span id="publish_time">2024年3月24日 22:38</span>
  <div id="js_content">
    <p>This public article has enough useful content to become a semantic article rather than a generic page.</p>
    <p><img data-src="https://mmbiz.qpic.cn/mmbiz_jpg/example/article.jpg?wx_fmt=jpeg" data-alt="Article illustration"></p>
    <div class="code-snippet__fix"><span class="code-snippet__line-index">1</span><pre data-lang="javascript"><code>const answer = 42;</code></pre></div>
    <div class="qr_code_pc">Scan this unrelated QR code.</div>
  </div>
  </body></html>`;

describe('WeChat Official Account adapter', () => {
  it('returns a typed public article from a normal public article response', async () => {
    const renderPageHtml = vi.fn();
    const result = await extractUrl('https://mp.weixin.qq.com/s/oBz-oik0i9YM2Uia_aadjw?utm_source=test', {
      fetcher: fetcher(articleHtml),
      renderPageHtml,
      allowBrowser: async () => true,
    });
    const publicResult = toPublicExtractionResult(result);

    expect(result).toMatchObject({
      type: 'article',
      source: 'wechat',
      id: 'oBz-oik0i9YM2Uia_aadjw',
      title: 'A public WeChat article',
      author: 'Example Official Account',
      publishedAt: '2024-03-24T14:38:00.000Z',
      method: 'wechat-html',
      attributes: {
        publisher: 'Example Official Account',
        description: 'A detailed public WeChat article summary.',
        language: 'zh-CN',
      },
    });
    expect(result.content).toContain('This public article has enough useful content');
    expect(result.content).toContain('https://mmbiz.qpic.cn/mmbiz_jpg/example/article.jpg?wx_fmt=jpeg');
    expect(result.content).toContain('const answer = 42;');
    expect(result.content).not.toContain('Scan this unrelated QR code');
    expect(result.media).toEqual([{
      type: 'image',
      url: 'https://mmbiz.qpic.cn/mmbiz_jpg/example/article.jpg?wx_fmt=jpeg',
      alt: 'Article illustration',
    }]);
    expect(publicResult).toMatchObject({ schemaVersion: 1, type: 'article', source: 'wechat' });
    expect(publicResult).not.toHaveProperty('method');
    expect(renderPageHtml).not.toHaveBeenCalled();
  });

  it('supports signed canonical article URLs', async () => {
    const result = await extractUrl(
      'https://mp.weixin.qq.com/s?__biz=MzA4MDAwMDAwMA==&mid=2650000000&idx=1&sn=abc123def456',
      { fetcher: fetcher(articleHtml) },
    );

    expect(result).toMatchObject({ source: 'wechat', id: 'abc123def456', method: 'wechat-html' });
  });

  it('normalizes a displayed China Standard Time publication date when no epoch is exposed', async () => {
    const result = await extractUrl('https://mp.weixin.qq.com/s/oBz-oik0i9YM2Uia_aadjw', {
      fetcher: fetcher(articleHtml.replace('<script>var create_time = "1711291080";</script>', '')),
    });

    expect(result.publishedAt).toBe('2024-03-24T14:38:00.000Z');
  });

  it('fails closed on the WeChat verification page without launching Browser Run', async () => {
    const renderPageHtml = vi.fn();
    const verification = `<!doctype html><html><head><title>微信公众平台</title>
      <script src="/mmbizwap/zh_CN/htmledition/js/secitptpage/verify.js"></script></head><body>
      <h2>环境异常</h2><p>当前环境异常，完成验证后即可继续访问。</p><a id="js_verify">去验证</a>
      </body></html>`;

    await expect(extractUrl('https://mp.weixin.qq.com/s/oBz-oik0i9YM2Uia_aadjw', {
      fetcher: fetcher(verification),
      renderPageHtml,
      allowBrowser: async () => true,
    })).rejects.toMatchObject({ code: 'source_blocked', status: 502 });
    expect(renderPageHtml).not.toHaveBeenCalled();
  });

  it('fails closed when a WeChat article redirects to its verification route', async () => {
    const redirectingFetcher = vi.fn(async (input: RequestInfo | URL) => {
      const url = input.toString();
      if (url.includes('/mp/wappoc_appmsgcaptcha')) {
        return new Response('<html><body>Verification shell</body></html>', {
          headers: { 'Content-Type': 'text/html' },
        });
      }
      return new Response('', {
        status: 302,
        headers: { Location: '/mp/wappoc_appmsgcaptcha?target_url=article' },
      });
    }) as unknown as typeof fetch;

    await expect(extractUrl('https://mp.weixin.qq.com/s/oBz-oik0i9YM2Uia_aadjw', {
      fetcher: redirectingFetcher,
    })).rejects.toMatchObject({ code: 'source_blocked', status: 502 });
    expect(redirectingFetcher).toHaveBeenCalledTimes(2);
  });

  it('does not fall back to generic or browser extraction when the article container is absent', async () => {
    const renderPageHtml = vi.fn();
    await expect(extractUrl('https://mp.weixin.qq.com/s/oBz-oik0i9YM2Uia_aadjw', {
      fetcher: fetcher('<html><body><main>Ordinary but incomplete public article shell.</main></body></html>'),
      renderPageHtml,
      allowBrowser: async () => true,
    })).rejects.toMatchObject({ code: 'extraction_failed', status: 422 });
    expect(renderPageHtml).not.toHaveBeenCalled();
  });
});
