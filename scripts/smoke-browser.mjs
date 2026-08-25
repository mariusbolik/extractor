import assert from 'node:assert/strict';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { chromium } from 'playwright';
import { alternativePages, platformArticles } from '../src/features/marketing/content.ts';
import { platformPageList } from '../src/features/marketing/platform-pages.ts';

const origin = (process.env.EXTRACTOR_ORIGIN || 'https://webstractor.com').replace(/\/$/, '');
const apiOrigin = (process.env.EXTRACTOR_API_ORIGIN || 'https://api.webstractor.com').replace(/\/$/, '');
const apiKey = process.env.EXTRACTOR_API_KEY?.trim() || null;
const hankoSession = process.env.EXTRACTOR_HANKO_SESSION?.trim() || null;
const serviceSubject = process.env.EXTRACTOR_SERVICE_SUBJECT?.trim() || null;
const allowExhaustedAnonymousQuota = process.env.EXTRACTOR_SMOKE_ALLOW_EXHAUSTED_ANONYMOUS_QUOTA === '1';
if (!apiKey && !hankoSession) {
  throw new Error('EXTRACTOR_API_KEY or EXTRACTOR_HANKO_SESSION is required for the authenticated production Chromium suite. The suite separately verifies one anonymous MISS/HIT without using account credentials.');
}
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
  colorScheme: 'light',
  extraHTTPHeaders: apiKey ? {
    Authorization: `Bearer ${apiKey}`,
    ...(serviceSubject ? { 'X-Extractr-Service-Subject': serviceSubject } : {}),
  } : hankoSession ? { 'X-Webstractor-Web-Client': '1' } : {},
});
if (hankoSession) {
  await context.addCookies([{
    name: 'hanko',
    value: hankoSession,
    url: origin,
    httpOnly: false,
    secure: true,
    sameSite: 'Lax',
  }]);
}
// Analytics ingestion rejects automated browsers with 403. Stub only that
// third-party beacon so console assertions remain about webstractor.com itself;
// the page still verifies the production script URL and site code below.
await context.route('https://api.pirsch.io/**', (route) => route.fulfill({ status: 204 }));
await context.addInitScript(() => {
  Object.defineProperty(navigator, 'modelContext', {
    configurable: true,
    value: {
      registerTool(tool) {
        globalThis.__extractorRegisteredTools ??= [];
        globalThis.__extractorRegisteredTools.push(tool);
      },
    },
  });
});
// Keep the one anonymous MISS/HIT assertion isolated from the authenticated
// context used for the broader suite so it cannot consume that context's
// account-backed requests or inherit its Bearer header.
const anonymousContext = await browser.newContext({
  viewport: { width: 1280, height: 720 },
  colorScheme: 'light',
});
const page = await context.newPage();
const mcpClient = new Client({ name: 'extractor-production-smoke', version: '1.0.0' });
const browserErrors = [];
const platformRoutes = platformPageList.map((platform) => `/${platform.slug}/`);

page.on('pageerror', (error) => browserErrors.push(`pageerror: ${error.message}`));
page.on('console', (message) => {
  if (message.type() === 'error') browserErrors.push(`console: ${message.text()}`);
});
page.on('response', (response) => {
  if (response.status() >= 400) browserErrors.push(`response: HTTP ${response.status()} ${response.url()}`);
});

async function assertNoHorizontalOverflow(label) {
  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    content: document.documentElement.scrollWidth,
  }));
  assert.ok(
    dimensions.content <= dimensions.viewport + 1,
    `${label} has horizontal overflow: ${dimensions.content}px in ${dimensions.viewport}px`,
  );
}

function assertEntity(entity, expectedSource, expectedType, expectContent = false) {
  assert.equal(entity.source, expectedSource);
  assert.equal(entity.type, expectedType);
  assert.equal(Object.hasOwn(entity, 'kind'), false, 'Legacy kind field is still public');
  assert.equal(Object.hasOwn(entity, 'method'), false, 'Internal extraction method leaked publicly');
  assert.equal(typeof entity.url, 'string');
  assert.ok(entity.id === null || typeof entity.id === 'string');
  assert.ok(entity.title === null || typeof entity.title === 'string');
  assert.ok(entity.author === null || typeof entity.author === 'string');
  assert.ok(entity.publishedAt === null || typeof entity.publishedAt === 'string');
  if (expectContent) assert.equal(typeof entity.content, 'string', 'Extraction JSON omitted readable content');
  else assert.equal(Object.hasOwn(entity, 'content'), false, 'Readable content leaked into content-free JSON');
  assert.ok(Array.isArray(entity.media));
  assert.equal(typeof entity.attributes, 'object');
  if (expectedType === 'feed' || expectedType === 'profile') assert.ok(Array.isArray(entity.items));
  else assert.equal(Object.hasOwn(entity, 'items'), false, `${expectedType} must not expose items`);
}

function assertIntegerPrices(entity) {
  if (entity.attributes?.price !== undefined) {
    assert.ok(Number.isInteger(entity.attributes.price) && entity.attributes.price >= 0, 'Product price is not an integer minor-unit value');
  }
  for (const variant of entity.attributes?.variants || []) {
    if (variant.price !== undefined) assert.ok(Number.isInteger(variant.price) && variant.price >= 0, 'Variant price is not an integer minor-unit value');
  }
  for (const item of entity.items || []) assertIntegerPrices(item);
}

function pdfFixture(text) {
  const stream = `BT\n/F1 18 Tf\n72 720 Td\n(${text.replace(/[()\\]/g, '\\$&')}) Tj\nET`;
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>\nendobj',
    `4 0 obj\n<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream\nendobj`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj',
  ];
  let source = '%PDF-1.4\n';
  const offsets = [0];
  for (const object of objects) {
    offsets.push(Buffer.byteLength(source));
    source += `${object}\n`;
  }
  const xrefOffset = Buffer.byteLength(source);
  source += `xref\n0 6\n0000000000 65535 f \n`;
  source += offsets.slice(1).map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
  source += `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return Buffer.from(source);
}

async function submitExtraction({ url, format, source, type, text }) {
  const endpoint = new URL('/v1/extract', apiOrigin);
  endpoint.searchParams.set('url', url);
  endpoint.searchParams.set('format', format);
  const response = await page.request.get(endpoint.toString());
  assert.equal(response.status(), 200, `${source} returned HTTP ${response.status()} for ${url}`);
  const body = await response.text();
  if (format === 'json') {
    const payload = JSON.parse(body);
    assert.equal(payload.schemaVersion, 1);
    const isCollection = type === 'feed' || type === 'profile';
    assertEntity(payload, source, type, !isCollection);
    if (isCollection) {
      assert.equal(Object.hasOwn(payload, 'content'), false, `${source} collection JSON contains root Markdown`);
      for (const item of payload.items) {
        assert.equal(Object.hasOwn(item, 'content'), false, `${source} collection item contains Markdown`);
      }
    }
    assertIntegerPrices(payload);
  } else {
    assert.match(body, text, `${source} response did not contain expected content`);
    assert.match(response.headers()['content-type'] || '', /^text\/markdown/i);
  }
}

try {
  const homeUrl = new URL('/', origin);
  homeUrl.searchParams.set('smoke', Date.now().toString());
  const home = await page.goto(homeUrl.toString(), { waitUntil: 'networkidle' });
  assert.equal(home?.status(), 200);
  assert.equal(await page.title(), 'observe.social — what’s happening, in public', 'Homepage SEO title uses the wrong product name');
  assert.match(home?.headers()['cache-control'] || '', /no-store/, 'Homepage is cacheable');
  assert.equal(home?.headers()['cloudflare-cdn-cache-control'], undefined, 'Homepage exposes an edge-cache directive');
  assert.equal(await page.locator('main h1').first().innerText(), 'What’s happening, in public.', 'Homepage headline is incorrect');
  assert.equal(await page.locator('head link[rel="icon"][type="image/png"][href="/favicon-96x96.png"][sizes="96x96"]').count(), 1, '96px PNG favicon link is missing');
  assert.equal(await page.locator('head link[rel="icon"][type="image/svg+xml"][href="/favicon.svg"]').count(), 1, 'SVG favicon link is missing');
  assert.equal(await page.locator('head link[rel="shortcut icon"][href="/favicon.ico"]').count(), 1, 'Shortcut favicon link is missing');
  assert.equal(await page.locator('head link[rel="apple-touch-icon"][href="/apple-touch-icon.png"][sizes="180x180"]').count(), 1, 'Apple touch icon link is missing');
  for (const asset of [
    '/favicon-96x96.png', '/favicon.svg', '/favicon.ico', '/apple-touch-icon.png',
    '/site.webmanifest', '/web-app-manifest-192x192.png', '/web-app-manifest-512x512.png',
  ]) {
    const response = await page.request.get(`${origin}${asset}`);
    assert.equal(response.status(), 200, `${asset} is unavailable`);
    assert.match(response.headers()['cache-control'] || '', /no-store/, `${asset} is cacheable`);
    assert.equal(response.headers()['cloudflare-cdn-cache-control'], undefined, `${asset} exposes an edge-cache directive`);
  }
  assert.deepEqual(await page.locator('.observe-nav a').allTextContents(), ['Now', 'Models', 'Security', 'API']);
  assert.equal(await page.locator('form.observe-search-form[action="/search/"][method="get"] input[name="q"]').count(), 1, 'Homepage observation search is missing');
  assert.equal(await page.locator('[data-source]').count(), 12, 'Homepage does not preserve all twelve intelligence lanes');
  assert.equal(await page.locator('.signal-group').count(), 3, 'Homepage does not separate conversation, models, and security');
  assert.equal(await page.locator('[data-source="github"]').count(), 1, 'Homepage GitHub signal lane is missing');
  const desktopFeedPositions = await page.locator('[data-source="model"] .feed-item').evaluateAll((items) => items.slice(0, 2).map((item) => item.getBoundingClientRect().top));
  assert.ok(desktopFeedPositions.length === 2 && desktopFeedPositions[1] > desktopFeedPositions[0], 'Desktop feed items are not stacked vertically');
  assert.equal(await page.locator('.platform-feed__icon img').first().evaluate((image) => image.naturalWidth > 0), true, 'Platform favicon did not load');
  assert.match(await page.locator('[data-source="github"] .feed-item__metrics').first().innerText(), /stars/, 'GitHub metrics are hidden');
  assert.match(await page.locator('[data-source="dev"] .feed-item__metrics').first().innerText(), /reactions|comments/, 'DEV metrics are hidden');
  const substackMetrics = page.locator('[data-source="substack"] .feed-item__metrics').first();
  if (await substackMetrics.count()) assert.match(await substackMetrics.innerText(), /likes|restacks|comments/, 'Substack metrics are hidden');
  assert.match(await page.locator('[data-source="stack-overflow"] .feed-item__metrics').first().innerText(), /score|answers|views/, 'Stack Overflow metrics are hidden');
  const expectedLaneControls = {
    model: ['Trending', 'Downloads', 'Likes', 'Newest'],
    dataset: ['Trending', 'Downloads', 'Likes', 'Newest'],
    space: ['Trending', 'Downloads', 'Likes', 'Newest'],
    'security-advisories': ['Critical', 'High', 'All', '24h', '7 days', '30 days'],
  };
  for (const [source, labels] of Object.entries(expectedLaneControls)) {
    assert.deepEqual(await page.locator(`[data-source="${source}"] [data-control]`).allTextContents(), labels, `${source} source-native controls are incomplete`);
  }
  for (const source of ['x', 'bluesky', 'reddit', 'hacker-news', 'github', 'dev', 'substack', 'stack-overflow']) {
    assert.equal(await page.locator(`[data-source="${source}"] [data-control]`).count(), 0, `${source} still exposes a competing per-card trend control`);
  }
  assert.deepEqual(await page.locator('[data-trend-mode]').allTextContents(), ['Rising', 'Popular', 'Latest'], 'Global discovery modes are incomplete');
  assert.deepEqual(await page.locator('[data-trend-window]').allTextContents(), ['1h', '24h', '7d'], 'Global trend windows are incomplete');
  assert.equal(await page.locator('[data-trend-mode="rising"]').getAttribute('aria-pressed'), 'true', 'Homepage does not default to Rising');
  assert.equal(await page.locator('[data-trend-window="24h"]').getAttribute('aria-pressed'), 'true', 'Homepage does not default to the 24-hour window');
  assert.match(await page.locator('[data-source="x"] [data-lane-summary]').innerText(), /Rising.*24h.*view velocity/i, 'X lane does not explain its Rising methodology');
  const xMetricLabels = await page.locator('[data-source="x"] .feed-item__metrics').allTextContents();
  if (xMetricLabels.length > 0) {
    assert.equal(xMetricLabels.every((label) => /views/.test(label) && /likes/.test(label)), true, 'X post views or likes are hidden');
  }
  await assertNoHorizontalOverflow('desktop observe homepage');

  const loginResponse = await anonymousContext.request.get(`${origin}/login/?smoke=${Date.now()}`);
  assert.equal(loginResponse.status(), 200, 'Locked login page is unavailable');
  assert.match(loginResponse.headers()['cache-control'] || '', /no-store/, 'Login page is cacheable');
  assert.match(loginResponse.headers()['x-robots-tag'] || '', /noindex/, 'Login page is indexable');
  const lockedLoginHtml = await loginResponse.text();
  assert.doesNotMatch(lockedLoginHtml, /<hanko-auth\b/i, 'Locked login HTML contains the Hanko component');
  assert.doesNotMatch(lockedLoginHtml, /@teamhanko|hanko-elements|auth\.extractor\.sh/i, 'Locked login HTML exposes the Hanko bundle or tenant URL');
  assert.match(lockedLoginHtml, /cf-turnstile|Sign-in is temporarily unavailable/i, 'Locked login does not show its Turnstile gate');
  assert.match(lockedLoginHtml, /<script[^>]+id="pianjs"[^>]+data-code="HtWyEgcWVShOy1wxwPv6D7V4XsX0GuKk"/i, 'Locked login omits global Pirsch analytics');

  const pricingResponse = await page.goto(`${origin}/pricing/?smoke=${Date.now()}`, { waitUntil: 'domcontentloaded' });
  assert.equal(pricingResponse?.status(), 200, 'Pricing page is unavailable');
  assert.match(pricingResponse?.headers()['cache-control'] || '', /no-store/, 'Pricing page is cacheable');
  assert.match(await page.locator('main').innerText(), /\$0\.49/i, 'Pricing is not denominated in USD');
  const pricingText = await page.locator('main').innerText();
  assert.match(pricingText, /10\s+requests \/ day/i, 'Pricing omits the anonymous daily allowance');
  assert.match(pricingText, /1,000\s+welcome credits/i, 'Pricing omits the new-account welcome bonus');
  assert.equal(await page.locator('a[href="/dashboard/"]').count() > 0, true, 'Pricing CTA does not open the dashboard');
  await page.locator('html').evaluate((element) => { element.dataset.theme = 'dark'; });
  await page.waitForTimeout(250);
  const pricingCta = page.getByRole('link', { name: /Claim 1,000 free credits/i });
  assert.equal(await pricingCta.evaluate((element) => getComputedStyle(element).backgroundColor), 'rgb(255, 255, 255)', 'Pricing CTA is not white in dark mode');
  assert.equal(await pricingCta.evaluate((element) => getComputedStyle(element).color), 'rgb(23, 20, 15)', 'Pricing CTA text is not dark in dark mode');
  const pirschScript = page.locator('script#pianjs');
  assert.equal(await pirschScript.count(), 1, 'Pricing does not contain exactly one Pirsch analytics script');
  assert.equal(await pirschScript.getAttribute('src'), 'https://api.pirsch.io/pa.js', 'Pricing loads the wrong Pirsch analytics script');
  assert.equal(await pirschScript.getAttribute('data-code'), 'HtWyEgcWVShOy1wxwPv6D7V4XsX0GuKk', 'Pricing uses the wrong Pirsch site code');
  await assertNoHorizontalOverflow('desktop pricing');

  const meteredUrl = new URL('/v1/extract', apiOrigin);
  meteredUrl.searchParams.set('url', `https://example.com/?meter-smoke=${Date.now()}`);
  meteredUrl.searchParams.set('format', 'json');
  const firstMetered = await anonymousContext.request.get(meteredUrl.toString());
  if (firstMetered.status() === 429 && allowExhaustedAnonymousQuota) {
    const payload = await firstMetered.json();
    assert.equal(payload.error?.code, 'daily_quota_exhausted', 'Exhausted anonymous smoke returned the wrong error code');
    assert.equal(payload.error?.message, 'The daily anonymous allowance is exhausted. Please create an account.', 'Exhausted anonymous smoke returned the wrong guidance');
    process.stderr.write('Anonymous MISS/HIT smoke skipped because this runner\'s daily production allowance is already exhausted.\n');
  } else {
    assert.equal(firstMetered.status(), 200, 'Anonymous metered miss failed');
    assert.equal(firstMetered.headers()['x-extractor-cache'], 'MISS', 'Unique anonymous request was not a cache miss');
    assert.match(firstMetered.headers()['x-extractor-free-remaining'] || '', /^\d+$/, 'Anonymous miss omitted its remaining allowance');
    const repeatedMetered = await anonymousContext.request.get(meteredUrl.toString());
    assert.equal(repeatedMetered.status(), 200, 'Repeated cache request failed');
    assert.equal(repeatedMetered.headers()['x-extractor-cache'], 'HIT', 'Repeated anonymous request was not a cache hit');
    assert.equal(repeatedMetered.headers()['x-extractor-free-remaining'], undefined, 'Cache hit leaked a metering header');
  }

  const invalidKeyUrl = new URL('/v1/extract', apiOrigin);
  invalidKeyUrl.searchParams.set('url', `https://example.com/?invalid-key-smoke=${Date.now()}`);
  const invalidKey = await anonymousContext.request.get(invalidKeyUrl.toString(), { headers: { Authorization: 'Bearer ext_live_invalid_smoke_key_value' } });
  assert.equal(invalidKey.status(), 401, 'Invalid API key did not return 401 on a cache miss');

  await page.goto(homeUrl.toString(), { waitUntil: 'networkidle' });
  const observeForm = page.locator('form.observe-search-form');
  const observeInput = observeForm.locator('input[name="q"]');
  assert.equal(await observeForm.getAttribute('action'), '/search/');
  assert.equal(await observeForm.getAttribute('method'), 'get');
  assert.equal(await observeInput.getAttribute('type'), 'search');
  assert.equal(await observeInput.getAttribute('maxlength'), '200');
  assert.equal(await observeForm.getByRole('button', { name: /Search/ }).count(), 1);
  assert.deepEqual(
    await page.locator('[data-source]').evaluateAll((lanes) => lanes.map((lane) => lane.getAttribute('data-source'))),
    ['x', 'bluesky', 'reddit', 'hacker-news', 'github', 'dev', 'substack', 'stack-overflow', 'model', 'dataset', 'space', 'security-advisories'],
    'Intelligence lanes changed order or lost a source',
  );
  assert.doesNotMatch(await page.locator('[data-status]').innerText(), /Refreshing current signals/i, 'Intelligence wall did not finish its first refresh');
  assert.equal(await page.locator('[data-source="github"] [data-items]').count(), 1, 'GitHub signal lane has no result container');
  assert.deepEqual(await page.locator('[data-trend-mode]').allTextContents(), ['Rising', 'Popular', 'Latest'], 'Homepage global discovery modes changed after refresh');
  assert.equal(await page.locator('[data-trend-mode="rising"]').getAttribute('aria-pressed'), 'true', 'Topic search does not default to Rising');
  assert.equal(await page.locator('[data-trend-window="24h"]').getAttribute('aria-pressed'), 'true', 'Topic search does not default to 24h');
  const firstXItem = page.locator('[data-source="x"] [data-items] a').first();
  if (await firstXItem.count() > 0) {
    const href = await firstXItem.getAttribute('href') || '';
    const topicQuery = await firstXItem.getAttribute('data-topic-query');
    if (topicQuery) assert.ok(topicQuery.length > 0, 'X topic does not expose its in-place drill-down query');
    else assert.match(href, /^https:\/\/x\.com\/[^/]+\/status\/\d+$/, 'X post does not link to its exact public URL');
  }
  assert.equal(await page.locator('.observe-footer a[href="/docs/"]').count(), 1, 'Observe footer does not link to developer docs');

  const risingUiResponsePromise = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return url.pathname === '/api/social/search' && url.searchParams.get('q') === 'Cloudflare Workers' && url.searchParams.get('mode') === 'rising' && url.searchParams.get('window') === '24h';
  });
  await observeInput.fill('Cloudflare Workers');
  await observeForm.getByRole('button', { name: /Search/ }).click();
  const risingUiResponse = await risingUiResponsePromise;
  assert.equal(risingUiResponse.status(), 200, 'Homepage Rising topic-search request failed');
  const risingPayload = await risingUiResponse.json();
  assert.equal(risingPayload.schemaVersion, 1, 'Homepage Rising topic search is not schema v1');
  assert.equal(risingPayload.attributes?.trendMode, 'rising', 'Homepage Rising response omits its discovery mode');
  assert.equal(risingPayload.attributes?.trendWindow, '24h', 'Homepage Rising response omits its observation window');
  assert.equal(Object.hasOwn(risingPayload, 'method'), false, 'Homepage Rising response leaked an internal method');
  await page.waitForFunction(() => !/Finding rising signals/i.test(document.querySelector('[data-status]')?.textContent || ''), null, { timeout: 30_000 });
  assert.equal(new URL(page.url()).pathname, '/', 'Homepage topic search navigated away from the signal board');
  assert.equal(await page.locator('[data-intelligence-wall]').getAttribute('data-topic-mode'), 'true', 'Homepage did not enter topic mode');
  assert.equal(await page.locator('[data-source="x"] [data-control]').count(), 0, 'Per-lane controls remain during global topic discovery');
  assert.match(await page.locator('[data-source="x"] [data-lane-summary]').innerText(), /Rising.*24h.*Cloudflare Workers/i, 'X card was not replaced with Rising topic results');
  assert.match(await page.locator('[data-source="github"] [data-items]').innerText(), /No topic search/i, 'GitHub card implies unsupported topic search');
  assert.match(await page.locator('[data-source="substack"] [data-items]').innerText(), /No topic search/i, 'Substack card implies unsupported topic search');

  const latestUiResponsePromise = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return url.pathname === '/api/social/search' && url.searchParams.get('q') === 'Cloudflare Workers' && url.searchParams.get('mode') === 'latest' && url.searchParams.get('window') === '24h';
  });
  await page.locator('[data-trend-mode="latest"]').click();
  assert.equal((await latestUiResponsePromise).status(), 200, 'Homepage Latest topic-search request failed');
  await page.waitForFunction(() => !/Finding latest signals/i.test(document.querySelector('[data-status]')?.textContent || ''), null, { timeout: 30_000 });
  assert.equal(await page.locator('[data-trend-mode="latest"]').getAttribute('aria-pressed'), 'true', 'Global discovery mode did not switch to Latest');
  assert.match(await page.locator('[data-source="x"] [data-lane-summary]').innerText(), /Latest.*24h.*Cloudflare Workers/i, 'Latest mode did not apply to the X card');
  const sevenDayUiResponsePromise = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return url.pathname === '/api/social/search' && url.searchParams.get('q') === 'Cloudflare Workers' && url.searchParams.get('mode') === 'latest' && url.searchParams.get('window') === '7d';
  });
  await page.locator('[data-trend-window="7d"]').click();
  assert.equal((await sevenDayUiResponsePromise).status(), 200, 'Homepage 7-day topic-search request failed');
  await page.waitForFunction(() => !/Finding latest signals/i.test(document.querySelector('[data-status]')?.textContent || ''), null, { timeout: 30_000 });
  assert.equal(await page.locator('[data-trend-window="7d"]').getAttribute('aria-pressed'), 'true', 'Global observation window did not switch to 7d');
  assert.match(await page.locator('[data-source="x"] [data-lane-summary]').innerText(), /Latest.*7d.*Cloudflare Workers/i, 'The 7-day window did not apply to the X card');
  assert.equal(new URL(page.url()).pathname, '/', 'Switching global trend controls navigated away from the homepage');
  await assertNoHorizontalOverflow('desktop in-place topic results');

  const overviewAfterClear = page.waitForResponse((response) => new URL(response.url()).pathname === '/api/intelligence/overview');
  await page.locator('[data-clear-topic]').click();
  assert.equal((await overviewAfterClear).status(), 200, 'Clearing the homepage topic failed to restore current signals');
  assert.equal(await page.locator('[data-intelligence-wall]').getAttribute('data-topic-mode'), 'false', 'Homepage stayed in topic mode after clearing');

  const resultUrl = new URL('/search/', origin);
  resultUrl.searchParams.set('q', 'Cloudflare Workers');
  const socialUiResponsePromise = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return url.pathname === '/api/social/search' && url.searchParams.get('q') === 'Cloudflare Workers';
  });
  const resultsResponse = await page.goto(resultUrl.toString(), { waitUntil: 'domcontentloaded' });
  assert.equal(resultsResponse?.status(), 200, 'Observe search page is unavailable');
  assert.equal(await page.title(), 'Observe: Cloudflare Workers — observe.social');
  assert.equal((await socialUiResponsePromise).status(), 200, 'Observe topic-search request failed');
  await page.waitForFunction(() => !/Reading public signals/i.test(document.querySelector('[data-results-status]')?.textContent || ''), null, { timeout: 30_000 });
  assert.equal(await page.locator('[data-results-body]').isVisible(), true, 'Observe topic results are hidden');
  assert.ok(await page.locator('.observe-result-group').count() >= 4, 'Observe topic results do not preserve per-platform context');
  assert.equal(await page.locator('.observe-result-group__heading h2', { hasText: /^Quora$/ }).count(), 1, 'Observe topic results omit the Quora source lane');
  await assertNoHorizontalOverflow('desktop observe results');
  await page.goto(homeUrl.toString(), { waitUntil: 'networkidle' });

  // Discovery metadata can still exist in a pre-deployment CDN object while
  // its previous one-hour TTL drains. A unique query validates the asset from
  // this deployment; the route now requires revalidation for future updates.
  const serverCardResponse = await page.request.get(`${origin}/.well-known/mcp/server-card.json?smoke=${Date.now()}`);
  assert.equal(serverCardResponse.status(), 200, 'MCP Server Card is unavailable');
  const serverCard = await serverCardResponse.json();
  assert.equal(serverCard.serverInfo?.name, 'webstractor.com');
  assert.equal(serverCard.serverInfo?.version, '1.16.0');
  assert.equal(serverCard.transport?.endpoint, `${origin}/mcp`);
  assert.equal(serverCard.capabilities?.tools, true);
  assert.equal(serverCard.capabilities?.resources, true);
  assert.equal(serverCard.resources?.some((resource) => resource.uri === 'ui://webstractor.com/finance/price-chart-v1.html'), true);
  assert.deepEqual(serverCard.tools?.map((tool) => tool.name), ['extract_public_url', 'search_web', 'discover_github_trends', 'discover_models', 'discover_security_advisories', 'get_x_profile', 'search_images', 'search_videos', 'search_places', 'search_hotels', 'search_news', 'search_stocks', 'get_market_movers', 'get_market_data']);

  const catalogResponse = await page.request.get(`${origin}/.well-known/api-catalog`);
  assert.equal(catalogResponse.status(), 200, 'API catalog is unavailable');
  const catalog = await catalogResponse.json();
  assert.equal(
    catalog.linkset?.[0]?.item?.some((item) => item.href === `${apiOrigin}/v1/news`),
    true,
    'API catalog does not advertise the news endpoint',
  );
  assert.equal(catalog.linkset?.[0]?.item?.some((item) => item.href === `${apiOrigin}/v1/images`), true, 'API catalog does not advertise the image endpoint');
  assert.equal(catalog.linkset?.[0]?.item?.some((item) => item.href === `${apiOrigin}/v1/autocomplete`), true, 'API catalog does not advertise autocomplete');
  assert.equal(catalog.linkset?.[0]?.item?.some((item) => item.href === `${apiOrigin}/v1/github/trends`), true, 'API catalog does not advertise GitHub trends');
  assert.equal(catalog.linkset?.[0]?.item?.some((item) => item.href === `${apiOrigin}/v1/models`), true, 'API catalog does not advertise model discovery');
  assert.equal(catalog.linkset?.[0]?.item?.some((item) => item.href === `${apiOrigin}/v1/security/advisories`), true, 'API catalog does not advertise security advisories');
  assert.equal(catalog.linkset?.[0]?.item?.some((item) => item.href === `${apiOrigin}/v1/x/search`), false, 'API catalog still advertises retired X post search');
  assert.equal(catalog.linkset?.[0]?.item?.some((item) => item.href === `${apiOrigin}/v1/x/users`), true, 'API catalog does not advertise exact X handle lookup');
  assert.equal(catalog.linkset?.[0]?.item?.some((item) => item.href === `${apiOrigin}/v1/videos`), true, 'API catalog does not advertise the video endpoint');
  assert.equal(catalog.linkset?.[0]?.item?.some((item) => item.href === `${apiOrigin}/v1/places`), true, 'API catalog does not advertise the place endpoint');
  assert.equal(catalog.linkset?.[0]?.item?.some((item) => item.href === `${apiOrigin}/v1/screenshot`), true, 'API catalog does not advertise the screenshot endpoint');
  assert.equal(catalog.linkset?.[0]?.item?.some((item) => item.href === `${apiOrigin}/v1/maps`), false, 'API catalog still advertises the deprecated maps alias');
  assert.equal(catalog.linkset?.[0]?.item?.some((item) => item.href === `${apiOrigin}/v1/finance`), true, 'API catalog does not advertise the finance endpoint');
  assert.equal(catalog.linkset?.[0]?.item?.some((item) => item.href === `${apiOrigin}/v1/finance/search`), true, 'API catalog does not advertise stock search');
  assert.equal(catalog.linkset?.[0]?.item?.some((item) => item.href === `${apiOrigin}/v1/finance/movers`), true, 'API catalog does not advertise market movers');
  const openApiResponse = await page.request.get(`${origin}/openapi.json`);
  assert.equal(openApiResponse.status(), 200, 'OpenAPI document is unavailable');
  const openApi = await openApiResponse.json();
  assert.equal(openApi.servers?.[0]?.url, `${apiOrigin}/v1`, 'OpenAPI uses the wrong canonical API server');
  assert.equal(openApi.paths?.['/news']?.get?.operationId, 'searchNews', 'OpenAPI does not describe the news endpoint');
  assert.equal(openApi.paths?.['/autocomplete']?.get?.operationId, 'autocompleteSearch', 'OpenAPI does not describe autocomplete');
  assert.equal(openApi.paths?.['/github/trends']?.get?.operationId, 'discoverGitHubTrends', 'OpenAPI does not describe GitHub trends');
  assert.equal(openApi.paths?.['/x/search'], undefined, 'OpenAPI still advertises retired X post search');
  assert.equal(openApi.paths?.['/x/users']?.get?.operationId, 'resolveXProfile', 'OpenAPI does not describe exact X handle lookup');
  assert.equal(openApi.paths?.['/images']?.get?.operationId, 'searchImages', 'OpenAPI does not describe the image endpoint');
  assert.equal(openApi.paths?.['/videos']?.get?.operationId, 'searchVideos', 'OpenAPI does not describe the video endpoint');
  assert.equal(openApi.paths?.['/places']?.get?.operationId, 'searchPlaces', 'OpenAPI does not describe the place endpoint');
  assert.equal(openApi.paths?.['/screenshot']?.get?.operationId, 'captureWebsiteScreenshot', 'OpenAPI does not describe the screenshot endpoint');
  assert.equal(openApi.paths?.['/maps'], undefined, 'OpenAPI still advertises the deprecated maps alias');
  assert.equal(openApi.paths?.['/finance']?.get?.operationId, 'getMarketData', 'OpenAPI does not describe the finance endpoint');
  assert.equal(openApi.paths?.['/finance/search']?.get?.operationId, 'searchFinanceInstruments', 'OpenAPI does not describe finance instrument search');
  assert.equal(openApi.paths?.['/finance/movers']?.get?.operationId, 'getMarketMovers', 'OpenAPI does not describe market movers');
  assert.equal(openApi.paths?.['/extract']?.post?.operationId, 'extractUploadedPdf', 'OpenAPI does not describe PDF uploads');
  assert.equal(openApi.paths?.['/search']?.get?.parameters?.some((parameter) => parameter.name === 'filetype'), true, 'OpenAPI does not describe PDF search');

  const versionCatalogResponse = await page.request.get(`${apiOrigin}/v1/`);
  assert.equal(versionCatalogResponse.status(), 200, 'Versioned API catalog is unavailable');
  const versionCatalog = await versionCatalogResponse.json();
  assert.equal(versionCatalog.baseUrl, `${apiOrigin}/v1`);
  assert.equal(versionCatalog.endpoints.includes(`${apiOrigin}/v1/search`), true);
  assert.equal(versionCatalog.endpoints.includes(`${apiOrigin}/v1/autocomplete`), true);
  assert.equal(versionCatalog.endpoints.includes(`${apiOrigin}/v1/github/trends`), true);
  assert.equal(versionCatalog.endpoints.includes(`${apiOrigin}/v1/screenshot`), true);
  const preflight = await page.request.fetch(`${apiOrigin}/v1/search`, {
    method: 'OPTIONS',
    headers: {
      Origin: 'https://client.example',
      'Access-Control-Request-Headers': 'Authorization',
      'Access-Control-Request-Method': 'GET',
    },
  });
  assert.equal(preflight.status(), 204, 'Versioned API CORS preflight failed');
  assert.equal(preflight.headers()['access-control-allow-origin'], '*');
  assert.match(preflight.headers()['access-control-allow-headers'] || '', /Authorization/i);
  assert.match(preflight.headers()['access-control-allow-methods'] || '', /GET/i);

  const screenshotTarget = `https://example.com/?webstractor_screenshot_smoke=${Date.now()}`;
  const screenshotUrl = new URL('/v1/screenshot', apiOrigin);
  screenshotUrl.searchParams.set('url', screenshotTarget);
  screenshotUrl.searchParams.set('width', '390');
  screenshotUrl.searchParams.set('height', '844');
  screenshotUrl.searchParams.set('format', 'webp');
  const screenshotMiss = await page.request.get(screenshotUrl.toString());
  assert.equal(screenshotMiss.status(), 200, `WebP screenshot returned HTTP ${screenshotMiss.status()}`);
  assert.match(screenshotMiss.headers()['content-type'] || '', /^image\/webp/i);
  assert.equal(screenshotMiss.headers()['x-webstractor-cache'], 'MISS');
  assert.match(screenshotMiss.headers().etag || '', /^"sha256-[a-f0-9]{64}"$/);
  const screenshotMissBytes = await screenshotMiss.body();
  assert.equal(screenshotMissBytes.subarray(0, 4).toString('ascii'), 'RIFF');
  assert.equal(screenshotMissBytes.subarray(8, 12).toString('ascii'), 'WEBP');

  const screenshotHit = await page.request.get(screenshotUrl.toString());
  assert.equal(screenshotHit.status(), 200, 'Repeated WebP screenshot failed');
  assert.equal(screenshotHit.headers()['x-webstractor-cache'], 'HIT');
  assert.equal(screenshotHit.headers().etag, screenshotMiss.headers().etag);
  assert.deepEqual(await screenshotHit.body(), screenshotMissBytes);
  assert.equal(screenshotHit.headers()['x-webstractor-credits-used'], undefined, 'Screenshot cache hit leaked metering headers');

  const pngScreenshotUrl = new URL(screenshotUrl);
  pngScreenshotUrl.searchParams.set('width', '800');
  pngScreenshotUrl.searchParams.set('height', '600');
  pngScreenshotUrl.searchParams.set('fullPage', 'true');
  pngScreenshotUrl.searchParams.set('format', 'png');
  const pngScreenshot = await page.request.get(pngScreenshotUrl.toString());
  assert.equal(pngScreenshot.status(), 200, `Full-page PNG screenshot returned HTTP ${pngScreenshot.status()}`);
  assert.match(pngScreenshot.headers()['content-type'] || '', /^image\/png/i);
  assert.deepEqual([...((await pngScreenshot.body()).subarray(0, 8))], [137, 80, 78, 71, 13, 10, 26, 10]);

  // A stable public WeChat article currently serves WeChat's verification
  // document to datacenter requests. Its dedicated adapter must surface that
  // safely instead of silently using generic extraction or Browser Run.
  const wechatVerificationUrl = new URL('/v1/extract', apiOrigin);
  wechatVerificationUrl.searchParams.set('url', 'https://mp.weixin.qq.com/s/1oasPjzoDmS5FnSmR5nwBQ');
  wechatVerificationUrl.searchParams.set('format', 'json');
  const wechatJson = await page.request.get(wechatVerificationUrl.toString());
  assert.equal(wechatJson.status(), 502, 'Verification-gated WeChat article did not fail closed');
  assert.match(wechatJson.headers()['cache-control'] || '', /(?:^|,)\s*no-store(?:,|$)/i);
  assert.deepEqual((await wechatJson.json()).error?.code, 'source_blocked');
  wechatVerificationUrl.searchParams.set('format', 'markdown');
  const wechatMarkdown = await page.request.get(wechatVerificationUrl.toString());
  assert.equal(wechatMarkdown.status(), 502, 'WeChat Markdown request did not fail closed');
  assert.match(wechatMarkdown.headers()['content-type'] || '', /^application\/json/i);
  assert.deepEqual((await wechatMarkdown.json()).error?.code, 'source_blocked');

  // Exercise both public representations before MCP. The repeated identical
  // JSON GET proves the new route participates in the Worker cache rather than
  // charging every agent for the same query.
  const searchJsonUrl = new URL('/v1/search', apiOrigin);
  // Use a broad, durable documentation query here. Very small domains can
  // legitimately disappear from an index and turn the browser smoke into an
  // upstream-indexing check rather than a product regression check.
  searchJsonUrl.searchParams.set('q', 'Workers runtime APIs');
  searchJsonUrl.searchParams.set('limit', '3');
  searchJsonUrl.searchParams.set('format', 'json');
  searchJsonUrl.searchParams.set('language', 'en-US');
  searchJsonUrl.searchParams.set('country', 'US');
  searchJsonUrl.searchParams.set('site', 'cloudflare.com');
  const searchMiss = await page.request.get(searchJsonUrl.toString());
  assert.equal(searchMiss.status(), 200, `Web search returned HTTP ${searchMiss.status()}`);
  assert.equal(searchMiss.headers()['x-webstractor-api-version'], '1');
  assert.equal(searchMiss.headers().deprecation, undefined, 'Canonical API response is marked deprecated');
  assert.equal(searchMiss.headers()['content-location'], searchJsonUrl.toString());
  const searchPayload = await searchMiss.json();
  assert.equal(searchPayload.schemaVersion, 1);
  assertEntity(searchPayload, 'web-search', 'feed');
  assert.equal(new URL(searchPayload.url).origin, apiOrigin);
  assert.equal(new URL(searchPayload.url).pathname, '/v1/search');
  assert.equal(searchPayload.attributes.language, 'en-US');
  assert.equal(searchPayload.attributes.country, 'US');
  assert.equal(searchPayload.attributes.site, 'cloudflare.com');
  assert.ok(searchPayload.items.length > 0 && searchPayload.items.length <= 3, 'Web search result count is outside the requested limit');
  assert.equal(searchPayload.items.every((item) => {
    const hostname = new URL(item.url).hostname;
    return hostname === 'cloudflare.com' || hostname.endsWith('.cloudflare.com');
  }), true, 'Hostname-restricted web search returned another site');
  for (const item of searchPayload.items) assertEntity(item, 'web-search', 'document');
  assert.ok(searchPayload.items.every((item) => {
    const text = `${item.title ?? ''} ${item.url}`;
    return /cloudflare/i.test(text) && /workers/i.test(text);
  }), 'Web search returned an unrelated result for Cloudflare Workers');
  assert.equal(searchPayload.items.some((item) => /cloudflare\.com/i.test(item.url)), true, 'Web search did not find Cloudflare documentation');
  let searchCacheStatus = '';
  for (let attempt = 0; attempt < 5 && searchCacheStatus !== 'HIT'; attempt += 1) {
    await page.waitForTimeout(200);
    const repeated = await page.request.get(searchJsonUrl.toString());
    assert.equal(repeated.status(), 200);
    searchCacheStatus = repeated.headers()['x-extractor-cache'] || '';
  }
  assert.equal(searchCacheStatus, 'HIT', 'Repeated web search was not served from the Worker cache');

  const legacySearchUrl = new URL('/api/search', origin);
  legacySearchUrl.search = searchJsonUrl.search;
  const legacySearch = await page.request.get(legacySearchUrl.toString());
  assert.equal(legacySearch.status(), 200, 'Legacy web-search compatibility alias failed');
  assert.equal(legacySearch.headers()['x-extractor-cache'], 'HIT', 'Legacy URL did not reuse the versioned API cache entry');
  assert.equal(legacySearch.headers().deprecation, 'true', 'Legacy API response omits its deprecation header');
  assert.equal(legacySearch.headers()['content-location'], searchJsonUrl.toString());
  assert.match(legacySearch.headers().link || '', /rel="successor-version"/);
  assert.equal(new URL((await legacySearch.json()).url).pathname, '/v1/search');

  const pdfSearchUrl = new URL('/v1/search', apiOrigin);
  pdfSearchUrl.searchParams.set('q', 'AI Index Report 2025');
  pdfSearchUrl.searchParams.set('filetype', 'pdf');
  pdfSearchUrl.searchParams.set('limit', '3');
  pdfSearchUrl.searchParams.set('format', 'json');
  const pdfSearch = await page.request.get(pdfSearchUrl.toString());
  assert.equal(pdfSearch.status(), 200, `PDF search returned HTTP ${pdfSearch.status()}`);
  const pdfSearchPayload = await pdfSearch.json();
  assertEntity(pdfSearchPayload, 'web-search', 'feed');
  assert.equal(pdfSearchPayload.attributes.fileType, 'pdf');
  assert.ok(pdfSearchPayload.items.length > 0, 'PDF search returned no direct PDF sources');
  assert.equal(pdfSearchPayload.items.every((item) => {
    assertEntity(item, 'web-search', 'document');
    return new URL(item.url).pathname.toLowerCase().endsWith('.pdf') && item.attributes.fileType === 'pdf';
  }), true, 'PDF search returned a non-PDF result');

  const remotePdfUrl = new URL('/v1/extract', apiOrigin);
  remotePdfUrl.searchParams.set('url', 'https://pdfobject.com/pdf/sample.pdf');
  remotePdfUrl.searchParams.set('format', 'json');
  const remotePdf = await page.request.get(remotePdfUrl.toString());
  assert.equal(remotePdf.status(), 200, `Remote PDF extraction returned HTTP ${remotePdf.status()}`);
  const remotePdfPayload = await remotePdf.json();
  assert.equal(remotePdfPayload.schemaVersion, 1);
  assertEntity(remotePdfPayload, 'pdf', 'document', true);
  assert.match(remotePdfPayload.id || '', /^pdf:sha256:[a-f0-9]{64}$/);
  assert.equal(remotePdfPayload.attributes.pageCount, 1);
  assert.equal(remotePdfPayload.attributes.fileType, 'pdf');
  remotePdfUrl.searchParams.set('format', 'markdown');
  const remotePdfMarkdown = await page.request.get(remotePdfUrl.toString());
  assert.equal(remotePdfMarkdown.status(), 200);
  assert.equal(remotePdfMarkdown.headers()['x-extractor-cache'], 'HIT', 'Remote PDF Markdown did not reuse the JSON extraction cache entry');
  assert.match(await remotePdfMarkdown.text(), /This is a simple PDF file/i);

  const uploadPdfUrl = new URL('/v1/extract', apiOrigin);
  uploadPdfUrl.searchParams.set('format', 'markdown');
  const uploadPdf = await page.request.post(uploadPdfUrl.toString(), {
    multipart: {
      file: {
        name: 'webstractor-smoke.pdf',
        mimeType: 'application/pdf',
        buffer: pdfFixture('Uploaded PDF extraction works.'),
      },
    },
  });
  assert.equal(uploadPdf.status(), 200, `PDF upload returned HTTP ${uploadPdf.status()}`);
  assert.match(uploadPdf.headers()['cache-control'] || '', /private,\s*no-store/i);
  assert.equal(uploadPdf.headers()['x-webstractor-cache'], 'BYPASS');
  assert.match(await uploadPdf.text(), /Uploaded PDF extraction works\./);

  uploadPdfUrl.searchParams.set('format', 'json');
  const uploadPdfJson = await page.request.post(uploadPdfUrl.toString(), {
    multipart: {
      file: {
        name: 'webstractor-smoke.pdf',
        mimeType: 'application/pdf',
        buffer: pdfFixture('Uploaded PDF JSON includes content.'),
      },
    },
  });
  assert.equal(uploadPdfJson.status(), 200, `JSON PDF upload returned HTTP ${uploadPdfJson.status()}`);
  const uploadPdfPayload = await uploadPdfJson.json();
  assertEntity(uploadPdfPayload, 'pdf', 'document', true);
  assert.match(uploadPdfPayload.content, /Uploaded PDF JSON includes content\./);

  const searchMarkdownUrl = new URL(searchJsonUrl);
  searchMarkdownUrl.searchParams.set('format', 'markdown');
  const searchMarkdown = await page.request.get(searchMarkdownUrl.toString());
  assert.equal(searchMarkdown.status(), 200);
  assert.equal(searchMarkdown.headers()['x-extractor-cache'], 'HIT', 'Web-search Markdown did not reuse the JSON cache entry');
  assert.match(searchMarkdown.headers()['content-type'] || '', /^text\/markdown/i);
  assert.match(await searchMarkdown.text(), /^# Search results for Workers runtime APIs/m);

  const autocompleteJsonUrl = new URL('/v1/autocomplete', apiOrigin);
  autocompleteJsonUrl.searchParams.set('q', 'cloudflare wor');
  autocompleteJsonUrl.searchParams.set('limit', '3');
  autocompleteJsonUrl.searchParams.set('format', 'json');
  autocompleteJsonUrl.searchParams.set('language', 'en-US');
  autocompleteJsonUrl.searchParams.set('country', 'US');
  const autocompleteJson = await page.request.get(autocompleteJsonUrl.toString());
  assert.equal(autocompleteJson.status(), 200, `Autocomplete returned HTTP ${autocompleteJson.status()}`);
  const autocompletePayload = await autocompleteJson.json();
  assert.equal(autocompletePayload.schemaVersion, 1);
  assertEntity(autocompletePayload, 'autocomplete', 'feed');
  assert.equal(new URL(autocompletePayload.url).pathname, '/v1/autocomplete');
  assert.equal(autocompletePayload.attributes.query, 'cloudflare wor');
  assert.equal(autocompletePayload.attributes.language, 'en-US');
  assert.equal(autocompletePayload.attributes.country, 'US');
  assert.ok(autocompletePayload.items.length > 0 && autocompletePayload.items.length <= 3, 'Autocomplete result count is outside the requested limit');
  for (const item of autocompletePayload.items) {
    assertEntity(item, 'autocomplete', 'document');
    assert.equal(new URL(item.url).pathname, '/v1/search');
    assert.equal(new URL(item.url).searchParams.get('q'), item.title);
  }
  const repeatedAutocomplete = await page.request.get(autocompleteJsonUrl.toString());
  assert.equal(repeatedAutocomplete.status(), 200);
  assert.equal(repeatedAutocomplete.headers()['x-extractor-cache'], 'HIT', 'Repeated autocomplete was not served from the Worker cache');
  const autocompleteMarkdownUrl = new URL(autocompleteJsonUrl);
  autocompleteMarkdownUrl.searchParams.set('format', 'markdown');
  const autocompleteMarkdown = await page.request.get(autocompleteMarkdownUrl.toString());
  assert.equal(autocompleteMarkdown.status(), 200);
  assert.equal(autocompleteMarkdown.headers()['x-extractor-cache'], 'HIT', 'Autocomplete Markdown did not reuse the JSON cache entry');
  assert.match(autocompleteMarkdown.headers()['content-type'] || '', /^text\/markdown/i);
  assert.match(await autocompleteMarkdown.text(), /^# Autocomplete suggestions for cloudflare wor/m);

  const retiredXSearchUrl = new URL('/v1/x/search', apiOrigin);
  retiredXSearchUrl.searchParams.set('q', 'Cloudflare Workers');
  const retiredXSearch = await page.request.get(retiredXSearchUrl.toString());
  assert.equal(retiredXSearch.status(), 410, `Retired X keyword search returned HTTP ${retiredXSearch.status()}`);
  assert.equal((await retiredXSearch.json()).error?.code, 'unsupported_operation');

  const xUserJsonUrl = new URL('/v1/x/users', apiOrigin);
  xUserJsonUrl.searchParams.set('q', '@Cloudflare');
  xUserJsonUrl.searchParams.set('format', 'json');
  const xUserJson = await page.request.get(xUserJsonUrl.toString());
  assert.equal(xUserJson.status(), 200, `X profile lookup returned HTTP ${xUserJson.status()}`);
  const xUserPayload = await xUserJson.json();
  assertEntity(xUserPayload, 'x', 'feed');
  assert.equal(xUserPayload.attributes.feedType, 'x-user-search');
  assert.equal(xUserPayload.items.length, 1, 'Exact X handle lookup did not return one profile');
  for (const item of xUserPayload.items) assertEntity(item, 'x', 'profile');
  const repeatedXUser = await page.request.get(xUserJsonUrl.toString());
  assert.equal(repeatedXUser.status(), 200);
  assert.equal(repeatedXUser.headers()['x-extractor-cache'], 'HIT', 'Repeated X profile lookup was not served from the Worker cache');
  const xUserMarkdownUrl = new URL(xUserJsonUrl);
  xUserMarkdownUrl.searchParams.set('format', 'markdown');
  const xUserMarkdown = await page.request.get(xUserMarkdownUrl.toString());
  assert.equal(xUserMarkdown.status(), 200);
  assert.equal(xUserMarkdown.headers()['x-extractor-cache'], 'HIT', 'X profile Markdown did not reuse the JSON cache entry');
  assert.match(await xUserMarkdown.text(), /^# X profile for @Cloudflare/m);

  const newsJsonUrl = new URL('/v1/news', apiOrigin);
  newsJsonUrl.searchParams.set('q', 'Cloudflare');
  newsJsonUrl.searchParams.set('limit', '3');
  newsJsonUrl.searchParams.set('format', 'json');
  newsJsonUrl.searchParams.set('language', 'en-US');
  newsJsonUrl.searchParams.set('country', 'US');
  newsJsonUrl.searchParams.set('timeframe', '30d');
  const newsMiss = await page.request.get(newsJsonUrl.toString());
  assert.equal(newsMiss.status(), 200, `News search returned HTTP ${newsMiss.status()}`);
  const newsPayload = await newsMiss.json();
  assert.equal(newsPayload.schemaVersion, 1);
  assertEntity(newsPayload, 'google-news', 'feed');
  assert.equal(newsPayload.attributes.feedType, 'news-search');
  assert.equal(newsPayload.attributes.query, 'Cloudflare');
  assert.equal(newsPayload.attributes.timeframe, '30d');
  assert.ok(newsPayload.items.length > 0 && newsPayload.items.length <= 3, 'News result count is outside the requested limit');
  for (const item of newsPayload.items) assertEntity(item, 'google-news', 'article');
  let newsCacheStatus = '';
  for (let attempt = 0; attempt < 5 && newsCacheStatus !== 'HIT'; attempt += 1) {
    await page.waitForTimeout(200);
    const repeated = await page.request.get(newsJsonUrl.toString());
    assert.equal(repeated.status(), 200);
    newsCacheStatus = repeated.headers()['x-extractor-cache'] || '';
  }
  assert.equal(newsCacheStatus, 'HIT', 'Repeated news search was not served from the Worker cache');

  const newsMarkdownUrl = new URL(newsJsonUrl);
  newsMarkdownUrl.searchParams.set('format', 'markdown');
  const newsMarkdown = await page.request.get(newsMarkdownUrl.toString());
  assert.equal(newsMarkdown.status(), 200);
  assert.equal(newsMarkdown.headers()['x-extractor-cache'], 'HIT', 'News Markdown did not reuse the JSON cache entry');
  assert.match(newsMarkdown.headers()['content-type'] || '', /^text\/markdown/i);
  assert.match(await newsMarkdown.text(), /^# News results for Cloudflare/m);

  const imageJsonUrl = new URL('/v1/images', apiOrigin);
  imageJsonUrl.searchParams.set('q', 'coral reef');
  imageJsonUrl.searchParams.set('limit', '3');
  imageJsonUrl.searchParams.set('format', 'json');
  imageJsonUrl.searchParams.set('usage', 'commercial');
  imageJsonUrl.searchParams.set('orientation', 'landscape');
  const imageResponse = await page.request.get(imageJsonUrl.toString());
  assert.equal(imageResponse.status(), 200, `Image search returned HTTP ${imageResponse.status()}`);
  const imagePayload = await imageResponse.json();
  assert.equal(imagePayload.schemaVersion, 1);
  assertEntity(imagePayload, 'image-search', 'feed');
  assert.equal(imagePayload.attributes.usage, 'commercial');
  assert.equal(imagePayload.attributes.orientation, 'landscape');
  assert.ok(imagePayload.items.length > 0 && imagePayload.items.length <= 3, 'Image result count is outside the requested limit');
  for (const item of imagePayload.items) {
    assertEntity(item, 'image-search', 'document');
    assert.equal(item.media[0]?.type, 'image');
  }
  let imageCacheStatus = '';
  for (let attempt = 0; attempt < 5 && imageCacheStatus !== 'HIT'; attempt += 1) {
    await page.waitForTimeout(200);
    const repeated = await page.request.get(imageJsonUrl.toString());
    assert.equal(repeated.status(), 200);
    imageCacheStatus = repeated.headers()['x-extractor-cache'] || '';
  }
  assert.equal(imageCacheStatus, 'HIT', 'Repeated image search was not served from the Worker cache');
  const imageMarkdownUrl = new URL(imageJsonUrl);
  imageMarkdownUrl.searchParams.set('format', 'markdown');
  const imageMarkdown = await page.request.get(imageMarkdownUrl.toString());
  assert.equal(imageMarkdown.status(), 200);
  assert.equal(imageMarkdown.headers()['x-extractor-cache'], 'HIT', 'Image-search Markdown did not reuse the JSON cache entry');
  assert.match(imageMarkdown.headers()['content-type'] || '', /^text\/markdown/i);
  assert.match(await imageMarkdown.text(), /^# Image results for coral reef/m);

  const videoJsonUrl = new URL('/v1/videos', apiOrigin);
  videoJsonUrl.searchParams.set('q', 'Taylor Swift');
  videoJsonUrl.searchParams.set('limit', '3');
  videoJsonUrl.searchParams.set('format', 'json');
  videoJsonUrl.searchParams.set('language', 'en-US');
  videoJsonUrl.searchParams.set('country', 'US');
  videoJsonUrl.searchParams.set('platform', 'youtube');
  videoJsonUrl.searchParams.set('sort', 'date');
  videoJsonUrl.searchParams.set('creator', 'Taylor Swift');
  const videoResponse = await page.request.get(videoJsonUrl.toString());
  assert.equal(videoResponse.status(), 200, `Video search returned HTTP ${videoResponse.status()}`);
  const videoPayload = await videoResponse.json();
  assert.equal(videoPayload.schemaVersion, 1);
  assertEntity(videoPayload, 'video-search', 'feed');
  assert.equal(videoPayload.attributes.language, 'en-US');
  assert.equal(videoPayload.attributes.country, 'US');
  assert.equal(videoPayload.attributes.videoPlatform, 'youtube');
  assert.equal(videoPayload.attributes.videoSort, 'date');
  assert.equal(videoPayload.attributes.videoCreator, 'Taylor Swift');
  assert.ok(videoPayload.items.length > 0 && videoPayload.items.length <= 3, 'Video result count is outside the requested limit');
  for (const item of videoPayload.items) {
    assertEntity(item, 'video-search', 'video');
    assert.match(new URL(item.url).hostname, /(?:^|\.)youtube\.com$|^youtu\.be$/);
    assert.equal(item.author, 'Taylor Swift');
  }
  assert.equal(typeof videoPayload.items[0]?.attributes?.publishedAtDisplay, 'string', 'Newest video result has no displayed upload time');
  let videoCacheStatus = '';
  for (let attempt = 0; attempt < 5 && videoCacheStatus !== 'HIT'; attempt += 1) {
    await page.waitForTimeout(200);
    const repeated = await page.request.get(videoJsonUrl.toString());
    assert.equal(repeated.status(), 200);
    videoCacheStatus = repeated.headers()['x-extractor-cache'] || '';
  }
  assert.equal(videoCacheStatus, 'HIT', 'Repeated video search was not served from the Worker cache');
  const videoMarkdownUrl = new URL(videoJsonUrl);
  videoMarkdownUrl.searchParams.set('format', 'markdown');
  let videoMarkdown;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    videoMarkdown = await page.request.get(videoMarkdownUrl.toString());
    if (videoMarkdown.status() === 200) break;
    await page.waitForTimeout(200);
  }
  assert.ok(videoMarkdown, 'Video Markdown request did not run');
  assert.equal(videoMarkdown.status(), 200);
  assert.equal(videoMarkdown.headers()['x-extractor-cache'], 'HIT', 'Video-search Markdown did not reuse the JSON cache entry');
  assert.match(videoMarkdown.headers()['content-type'] || '', /^text\/markdown/i);
  assert.match(await videoMarkdown.text(), /^# Video results for Taylor Swift/m);

  const placeJsonUrl = new URL('/v1/places', apiOrigin);
  placeJsonUrl.searchParams.set('q', 'Brandenburg Gate Berlin');
  placeJsonUrl.searchParams.set('limit', '3');
  placeJsonUrl.searchParams.set('format', 'json');
  placeJsonUrl.searchParams.set('language', 'de');
  placeJsonUrl.searchParams.set('country', 'DE');
  placeJsonUrl.searchParams.set('lat', '52.52');
  placeJsonUrl.searchParams.set('lon', '13.405');
  const placeResponse = await page.request.get(placeJsonUrl.toString());
  assert.equal(placeResponse.status(), 200, `Place search returned HTTP ${placeResponse.status()}`);
  const placePayload = await placeResponse.json();
  assert.equal(placePayload.schemaVersion, 1);
  assertEntity(placePayload, 'place-search', 'feed');
  assert.ok(
    placePayload.attributes.attribution === undefined
      || placePayload.attributes.attribution === '© OpenStreetMap contributors',
    'Place attribution must be omitted or the required OSM credit',
  );
  assert.equal(placePayload.attributes.language, 'de');
  assert.equal(placePayload.attributes.country, 'DE');
  assert.equal(placePayload.method, undefined);
  assert.doesNotMatch(JSON.stringify(placePayload), /tbm=map|overlaybfpr|photon|google\.com\/search/i);
  assert.ok(placePayload.items.length > 0 && placePayload.items.length <= 3, 'Place result count is outside the requested limit');
  for (const item of placePayload.items) {
    assertEntity(item, 'place-search', 'document');
    assert.equal(typeof item.attributes.latitude, 'number');
    assert.equal(typeof item.attributes.longitude, 'number');
  }
  let placeCacheStatus = '';
  for (let attempt = 0; attempt < 5 && placeCacheStatus !== 'HIT'; attempt += 1) {
    await page.waitForTimeout(200);
    const repeated = await page.request.get(placeJsonUrl.toString());
    assert.equal(repeated.status(), 200);
    placeCacheStatus = repeated.headers()['x-extractor-cache'] || '';
  }
  assert.equal(placeCacheStatus, 'HIT', 'Repeated place search was not served from the Worker cache');
  const placeMarkdownUrl = new URL(placeJsonUrl);
  placeMarkdownUrl.searchParams.set('format', 'markdown');
  const placeMarkdown = await page.request.get(placeMarkdownUrl.toString());
  assert.equal(placeMarkdown.status(), 200);
  assert.equal(placeMarkdown.headers()['x-extractor-cache'], 'HIT', 'Place-search Markdown did not reuse the JSON cache entry');
  assert.match(placeMarkdown.headers()['content-type'] || '', /^text\/markdown/i);
  assert.match(await placeMarkdown.text(), /^# Place results for Brandenburg Gate Berlin/m);

  // The deprecated alias must reuse the already-warm canonical Places entry,
  // return the canonical represented URL, and perform no duplicate search.
  const mapAliasUrl = new URL(placeJsonUrl);
  mapAliasUrl.pathname = '/v1/maps';
  const mapAliasResponse = await page.request.get(mapAliasUrl.toString());
  assert.equal(mapAliasResponse.status(), 200, `Deprecated maps alias returned HTTP ${mapAliasResponse.status()}`);
  assert.equal(mapAliasResponse.headers()['x-extractor-cache'], 'HIT', 'Deprecated maps alias did not share the Places cache entry');
  const mapAliasPayload = await mapAliasResponse.json();
  assertEntity(mapAliasPayload, 'place-search', 'feed');
  assert.equal(new URL(mapAliasPayload.url).pathname, '/v1/places');

  const githubTrendsUrl = new URL('/v1/github/trends', apiOrigin);
  githubTrendsUrl.searchParams.set('timeframe', '7d');
  githubTrendsUrl.searchParams.set('programmingLanguage', 'TypeScript');
  githubTrendsUrl.searchParams.set('limit', '3');
  githubTrendsUrl.searchParams.set('format', 'json');
  const githubTrendsResponse = await page.request.get(githubTrendsUrl.toString());
  assert.equal(githubTrendsResponse.status(), 200, `GitHub trends returned HTTP ${githubTrendsResponse.status()}`);
  const githubTrendsPayload = await githubTrendsResponse.json();
  assert.equal(githubTrendsPayload.schemaVersion, 1);
  assertEntity(githubTrendsPayload, 'github', 'feed');
  assert.equal(githubTrendsPayload.attributes.feedType, 'github-trends');
  assert.equal(githubTrendsPayload.attributes.timeframe, '7d');
  assert.equal(githubTrendsPayload.attributes.programmingLanguage, 'TypeScript');
  assert.ok(githubTrendsPayload.items.length > 0 && githubTrendsPayload.items.length <= 3, 'GitHub trend count is outside the requested limit');
  for (const [index, item] of githubTrendsPayload.items.entries()) {
    assertEntity(item, 'github', 'document');
    assert.equal(typeof item.attributes.repositoryFullName, 'string');
    assert.equal(item.attributes.programmingLanguage, 'TypeScript');
    assert.equal(item.attributes.trendRank, index + 1);
    assert.equal(item.attributes.trendTimeframe, '7d');
    if (item.attributes.starCount !== undefined) assert.ok(Number.isSafeInteger(item.attributes.starCount));
    if (item.attributes.forkCount !== undefined) assert.ok(Number.isSafeInteger(item.attributes.forkCount));
    if (item.attributes.starsInPeriod !== undefined) assert.ok(Number.isSafeInteger(item.attributes.starsInPeriod));
  }
  let githubTrendsCacheStatus = '';
  for (let attempt = 0; attempt < 5 && githubTrendsCacheStatus !== 'HIT'; attempt += 1) {
    await page.waitForTimeout(200);
    const repeated = await page.request.get(githubTrendsUrl.toString());
    assert.equal(repeated.status(), 200);
    githubTrendsCacheStatus = repeated.headers()['x-extractor-cache'] || '';
  }
  assert.equal(githubTrendsCacheStatus, 'HIT', 'Repeated GitHub trends request was not served from the Worker cache');
  const githubTrendsMarkdownUrl = new URL(githubTrendsUrl);
  githubTrendsMarkdownUrl.searchParams.set('format', 'markdown');
  const githubTrendsMarkdown = await page.request.get(githubTrendsMarkdownUrl.toString());
  assert.equal(githubTrendsMarkdown.status(), 200);
  assert.equal(githubTrendsMarkdown.headers()['x-extractor-cache'], 'HIT', 'GitHub-trends Markdown did not reuse the JSON cache entry');
  assert.match(githubTrendsMarkdown.headers()['content-type'] || '', /^text\/markdown/i);
  assert.match(await githubTrendsMarkdown.text(), /^# Trending GitHub repositories/m);

  const stockSearchUrl = new URL('/v1/finance/search', apiOrigin);
  stockSearchUrl.searchParams.set('q', 'Apple');
  stockSearchUrl.searchParams.set('limit', '5');
  stockSearchUrl.searchParams.set('format', 'json');
  const stockSearchResponse = await page.request.get(stockSearchUrl.toString());
  assert.equal(stockSearchResponse.status(), 200, `Stock search returned HTTP ${stockSearchResponse.status()}`);
  const stockSearchPayload = await stockSearchResponse.json();
  assertEntity(stockSearchPayload, 'finance', 'feed');
  assert.ok(stockSearchPayload.items.some((item) => item.attributes.tickerSymbol === 'AAPL'), 'Stock search did not return AAPL');
  let stockCacheStatus = '';
  for (let attempt = 0; attempt < 5 && stockCacheStatus !== 'HIT'; attempt += 1) {
    await page.waitForTimeout(200);
    const repeated = await page.request.get(stockSearchUrl.toString());
    assert.equal(repeated.status(), 200);
    stockCacheStatus = repeated.headers()['x-extractor-cache'] || '';
  }
  assert.equal(stockCacheStatus, 'HIT', 'Repeated stock search was not served from the Worker cache');
  const stockSearchMarkdownUrl = new URL(stockSearchUrl);
  stockSearchMarkdownUrl.searchParams.set('format', 'markdown');
  const stockSearchMarkdown = await page.request.get(stockSearchMarkdownUrl.toString());
  assert.equal(stockSearchMarkdown.status(), 200);
  assert.equal(stockSearchMarkdown.headers()['x-extractor-cache'], 'HIT', 'Stock-search Markdown did not reuse the JSON cache entry');
  assert.match(stockSearchMarkdown.headers()['content-type'] || '', /^text\/markdown/i);

  const moversJsonUrl = new URL('/v1/finance/movers', apiOrigin);
  moversJsonUrl.searchParams.set('list', 'gainers');
  moversJsonUrl.searchParams.set('limit', '3');
  moversJsonUrl.searchParams.set('format', 'json');
  const moversResponse = await page.request.get(moversJsonUrl.toString());
  assert.equal(moversResponse.status(), 200, `Market movers returned HTTP ${moversResponse.status()}`);
  const moversPayload = await moversResponse.json();
  assertEntity(moversPayload, 'finance', 'feed');
  assert.equal(moversPayload.attributes.feedType, 'market-movers');
  assert.equal(moversPayload.attributes.financeMoverList, 'gainers');
  assert.ok(moversPayload.items.length > 0 && moversPayload.items.length <= 3, 'Market mover count is outside the requested limit');
  for (const item of moversPayload.items) {
    assertEntity(item, 'finance', 'document');
    assert.equal(typeof item.attributes.tickerSymbol, 'string');
    assert.equal(typeof item.attributes.changePercent, 'number');
  }
  let moversCacheStatus = '';
  for (let attempt = 0; attempt < 5 && moversCacheStatus !== 'HIT'; attempt += 1) {
    await page.waitForTimeout(200);
    const repeated = await page.request.get(moversJsonUrl.toString());
    assert.equal(repeated.status(), 200);
    moversCacheStatus = repeated.headers()['x-extractor-cache'] || '';
  }
  assert.equal(moversCacheStatus, 'HIT', 'Repeated market movers request was not served from the Worker cache');
  const moversMarkdownUrl = new URL(moversJsonUrl);
  moversMarkdownUrl.searchParams.set('format', 'markdown');
  const moversMarkdown = await page.request.get(moversMarkdownUrl.toString());
  assert.equal(moversMarkdown.status(), 200);
  assert.equal(moversMarkdown.headers()['x-extractor-cache'], 'HIT', 'Market-movers Markdown did not reuse the JSON cache entry');
  assert.match(moversMarkdown.headers()['content-type'] || '', /^text\/markdown/i);
  assert.match(await moversMarkdown.text(), /^# Daily stock gainers/m);

  const financeJsonUrl = new URL('/v1/finance', apiOrigin);
  financeJsonUrl.searchParams.set('symbol', 'AAPL');
  financeJsonUrl.searchParams.set('timeframe', '5d');
  financeJsonUrl.searchParams.set('quote', 'EUR');
  financeJsonUrl.searchParams.set('format', 'json');
  const financeResponse = await page.request.get(financeJsonUrl.toString());
  assert.equal(financeResponse.status(), 200, `Finance returned HTTP ${financeResponse.status()}`);
  const financePayload = await financeResponse.json();
  assert.equal(financePayload.schemaVersion, 1);
  assertEntity(financePayload, 'finance', 'document');
  assert.equal(financePayload.attributes.tickerSymbol, 'AAPL');
  assert.equal(financePayload.attributes.historyTimeframe, '5d');
  assert.equal(financePayload.attributes.historyInterval, '15m');
  assert.equal(financePayload.attributes.currency, 'EUR');
  assert.equal(financePayload.attributes.quoteCurrency, 'EUR');
  assert.equal(typeof financePayload.attributes.listingCurrency, 'string');
  assert.equal(typeof financePayload.attributes.exchangeRate, 'number');
  assert.ok(financePayload.attributes.history.length <= 512, 'Finance history exceeds its point cap');
  let financeCacheStatus = '';
  for (let attempt = 0; attempt < 5 && financeCacheStatus !== 'HIT'; attempt += 1) {
    await page.waitForTimeout(200);
    const repeated = await page.request.get(financeJsonUrl.toString());
    assert.equal(repeated.status(), 200);
    financeCacheStatus = repeated.headers()['x-extractor-cache'] || '';
  }
  assert.equal(financeCacheStatus, 'HIT', 'Repeated finance request was not served from the Worker cache');
  const financeMarkdownUrl = new URL(financeJsonUrl);
  financeMarkdownUrl.searchParams.set('format', 'markdown');
  const financeMarkdown = await page.request.get(financeMarkdownUrl.toString());
  assert.equal(financeMarkdown.status(), 200);
  assert.equal(financeMarkdown.headers()['x-extractor-cache'], 'HIT', 'Finance Markdown did not reuse the JSON cache entry');
  assert.match(financeMarkdown.headers()['content-type'] || '', /^text\/markdown/i);
  assert.match(await financeMarkdown.text(), /Price history \(5d, 15m\)/i);

  if (apiKey) {
  await mcpClient.connect(new StreamableHTTPClientTransport(
    new URL(`${origin}/mcp`),
    apiKey || hankoSession ? {
      requestInit: {
        headers: {
          ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : { Cookie: `hanko=${hankoSession}` }),
          ...(serviceSubject ? { 'X-Extractr-Service-Subject': serviceSubject } : {}),
        },
      },
    } : undefined,
  ));
  const tools = await mcpClient.listTools();
  assert.deepEqual(tools.tools.map((tool) => tool.name), ['extract_public_url', 'get_x_profile', 'search_images', 'search_videos', 'search_hotels', 'search_places', 'search_web', 'discover_github_trends', 'discover_models', 'discover_security_advisories', 'search_news', 'search_stocks', 'get_market_movers', 'get_market_data']);
  const financeTool = tools.tools.find((tool) => tool.name === 'get_market_data');
  assert.equal(financeTool?._meta?.ui?.resourceUri, 'ui://webstractor.com/finance/price-chart-v1.html');
  const resources = await mcpClient.listResources();
  const financeResource = resources.resources.find((resource) => resource.uri === 'ui://webstractor.com/finance/price-chart-v1.html');
  assert.ok(financeResource, 'MCP finance chart resource is not discoverable');
  assert.equal(financeResource.mimeType, 'text/html;profile=mcp-app');
  const financeApp = await mcpClient.readResource({ uri: financeResource.uri });
  const financeAppHtml = financeApp.contents.find((item) => item.uri === financeResource.uri)?.text;
  assert.ok(financeAppHtml, 'MCP finance chart resource has no HTML');
  assert.match(financeAppHtml, /Price trend/);
  assert.doesNotMatch(financeAppHtml, /<script[^>]+src=/i, 'MCP finance chart loads an external script');
  const mcpSearchResult = await mcpClient.callTool({
    name: 'search_web',
    arguments: { query: 'Cloudflare Workers', format: 'json', limit: 3, language: 'en-US', country: 'US', site: 'cloudflare.com' },
  });
  assert.notEqual(mcpSearchResult.isError, true, 'MCP search returned a tool error');
  const mcpSearchText = mcpSearchResult.content.find((item) => item.type === 'text')?.text;
  assert.ok(mcpSearchText, 'MCP search did not return text content');
  assertEntity(JSON.parse(mcpSearchText), 'web-search', 'feed');
  assert.equal(JSON.parse(mcpSearchText).attributes.site, 'cloudflare.com');
  assertEntity(mcpSearchResult.structuredContent, 'web-search', 'feed');
  const mcpGitHubTrendsResult = await mcpClient.callTool({
    name: 'discover_github_trends',
    arguments: { timeframe: '7d', programmingLanguage: 'TypeScript', format: 'json', limit: 3 },
  });
  assert.notEqual(mcpGitHubTrendsResult.isError, true, 'MCP GitHub trends returned a tool error');
  assertEntity(mcpGitHubTrendsResult.structuredContent, 'github', 'feed');
  assert.equal(mcpGitHubTrendsResult.structuredContent?.attributes?.feedType, 'github-trends');
  assert.equal(mcpGitHubTrendsResult.structuredContent?.attributes?.timeframe, '7d');
  assert.ok(mcpGitHubTrendsResult.structuredContent?.items?.every((item) => item.source === 'github'));
  const mcpModelResult = await mcpClient.callTool({
    name: 'discover_models',
    arguments: { query: 'text generation', type: 'model', sort: 'trending', format: 'json', limit: 3 },
  });
  assert.notEqual(mcpModelResult.isError, true, 'MCP model discovery returned a tool error');
  assertEntity(mcpModelResult.structuredContent, 'model-search', 'feed');
  const mcpAdvisoryResult = await mcpClient.callTool({
    name: 'discover_security_advisories',
    arguments: { ecosystem: 'npm', timeframe: '30d', format: 'json', limit: 3 },
  });
  assert.notEqual(mcpAdvisoryResult.isError, true, 'MCP advisory discovery returned a tool error');
  assertEntity(mcpAdvisoryResult.structuredContent, 'security-advisories', 'feed');
  const mcpXProfileResult = await mcpClient.callTool({
    name: 'get_x_profile',
    arguments: { handle: '@Cloudflare', format: 'json' },
  });
  assert.notEqual(mcpXProfileResult.isError, true, 'MCP X profile lookup returned a tool error');
  assertEntity(mcpXProfileResult.structuredContent, 'x', 'feed');
  assert.equal(mcpXProfileResult.structuredContent?.attributes?.feedType, 'x-user-search');
  assert.equal(mcpXProfileResult.structuredContent?.items?.length, 1);
  const mcpImageResult = await mcpClient.callTool({
    name: 'search_images',
    arguments: { query: 'coral reef', format: 'json', limit: 3, usage: 'commercial', orientation: 'landscape' },
  });
  assert.notEqual(mcpImageResult.isError, true, 'MCP image search returned a tool error');
  const mcpImageText = mcpImageResult.content.find((item) => item.type === 'text')?.text;
  assert.ok(mcpImageText, 'MCP image search did not return text content');
  assertEntity(JSON.parse(mcpImageText), 'image-search', 'feed');
  const mcpVideoResult = await mcpClient.callTool({
    name: 'search_videos',
    arguments: { query: 'Taylor Swift', format: 'json', limit: 3, language: 'en-US', country: 'US', platform: 'youtube', sort: 'date', creator: 'Taylor Swift' },
  });
  assert.notEqual(mcpVideoResult.isError, true, 'MCP video search returned a tool error');
  const mcpVideoText = mcpVideoResult.content.find((item) => item.type === 'text')?.text;
  assert.ok(mcpVideoText, 'MCP video search did not return text content');
  assert.equal(JSON.parse(mcpVideoText).attributes.videoSort, 'date');
  assert.equal(JSON.parse(mcpVideoText).attributes.videoCreator, 'Taylor Swift');
  assertEntity(mcpVideoResult.structuredContent, 'video-search', 'feed');
  const mcpPlaceResult = await mcpClient.callTool({
    name: 'search_places',
    arguments: { query: 'Brandenburg Gate Berlin', format: 'json', limit: 3, language: 'de', country: 'DE', lat: 52.52, lon: 13.405 },
  });
  assert.notEqual(mcpPlaceResult.isError, true, 'MCP place search returned a tool error');
  const mcpPlaceText = mcpPlaceResult.content.find((item) => item.type === 'text')?.text;
  assert.ok(mcpPlaceText, 'MCP place search did not return text content');
  assertEntity(JSON.parse(mcpPlaceText), 'place-search', 'feed');
  const mcpNewsResult = await mcpClient.callTool({
    name: 'search_news',
    arguments: { query: 'Cloudflare', format: 'json', limit: 3, language: 'en-US', country: 'US', timeframe: '30d' },
  });
  assert.notEqual(mcpNewsResult.isError, true, 'MCP news search returned a tool error');
  const mcpNewsText = mcpNewsResult.content.find((item) => item.type === 'text')?.text;
  assert.ok(mcpNewsText, 'MCP news search did not return text content');
  assertEntity(JSON.parse(mcpNewsText), 'google-news', 'feed');
  const mcpStockResult = await mcpClient.callTool({
    name: 'search_stocks',
    arguments: { query: 'Apple', format: 'json', limit: 5 },
  });
  assert.notEqual(mcpStockResult.isError, true, 'MCP stock search returned a tool error');
  const mcpStockText = mcpStockResult.content.find((item) => item.type === 'text')?.text;
  assert.ok(mcpStockText, 'MCP stock search did not return text content');
  assertEntity(JSON.parse(mcpStockText), 'finance', 'feed');
  const mcpMoversResult = await mcpClient.callTool({
    name: 'get_market_movers',
    arguments: { list: 'gainers', format: 'json', limit: 3 },
  });
  assert.notEqual(mcpMoversResult.isError, true, 'MCP market movers returned a tool error');
  const mcpMoversText = mcpMoversResult.content.find((item) => item.type === 'text')?.text;
  assert.ok(mcpMoversText, 'MCP market movers did not return text content');
  assertEntity(JSON.parse(mcpMoversText), 'finance', 'feed');
  assert.equal(mcpMoversResult.structuredContent.attributes.financeMoverList, 'gainers');
  const mcpFinanceResult = await mcpClient.callTool({
    name: 'get_market_data',
    arguments: { symbol: 'AAPL', format: 'json', timeframe: '5d', quote: 'EUR' },
  });
  assert.notEqual(mcpFinanceResult.isError, true, 'MCP finance returned a tool error');
  const mcpFinanceText = mcpFinanceResult.content.find((item) => item.type === 'text')?.text;
  assert.ok(mcpFinanceText, 'MCP finance did not return text content');
  assertEntity(JSON.parse(mcpFinanceText), 'finance', 'document');
  assertEntity(mcpFinanceResult.structuredContent, 'finance', 'document');
  assert.equal(mcpFinanceResult.structuredContent.attributes.currency, 'EUR');

  // Render the exact MCP resource with a minimal standards-compatible host
  // bridge. This verifies that the production bundle consumes the tool's
  // structured content and draws its chart, rather than only checking strings.
  const appErrors = [];
  const appPage = await context.newPage();
  appPage.on('pageerror', (error) => appErrors.push(`pageerror: ${error.message}`));
  appPage.on('console', (message) => {
    if (message.type() === 'error') appErrors.push(`console: ${message.text()}`);
  });
  await appPage.addInitScript((toolResult) => {
    window.addEventListener('message', (event) => {
      const message = event.data;
      if (!message || message.jsonrpc !== '2.0') return;
      if (message.method === 'ui/initialize' && message.id !== undefined) {
        window.postMessage({
          jsonrpc: '2.0',
          id: message.id,
          result: {
            protocolVersion: '2026-01-26',
            hostInfo: { name: 'extractor-smoke-host', version: '1.0.0' },
            hostCapabilities: {},
            hostContext: { theme: 'light', platform: 'web' },
          },
        }, '*');
      }
      if (message.method === 'ui/notifications/initialized') {
        window.postMessage({
          jsonrpc: '2.0',
          method: 'ui/notifications/tool-result',
          params: toolResult,
        }, '*');
      }
    });
  }, mcpFinanceResult);
  await appPage.route('https://mcp-finance-app.test/**', (route) => route.fulfill({
    status: 200,
    contentType: 'text/html; charset=utf-8',
    body: financeAppHtml,
  }));
  await appPage.goto('https://mcp-finance-app.test/');
  await appPage.locator('#chart-section').waitFor({ state: 'visible' });
  assert.match(await appPage.locator('#instrument').textContent() || '', /AAPL|Apple/i);
  assert.ok((await appPage.locator('#line').getAttribute('d'))?.startsWith('M '), 'MCP finance chart did not draw a line');
  assert.equal(await appPage.locator('html').evaluate((element) => element.scrollWidth <= element.clientWidth + 1), true, 'MCP finance chart overflows horizontally');
  assert.deepEqual(appErrors, [], `MCP finance App emitted browser errors:\n${appErrors.join('\n')}`);
  await appPage.close();
  const mcpResult = await mcpClient.callTool({
    name: 'extract_public_url',
    arguments: { url: 'https://example.com/', format: 'json' },
  });
  assert.notEqual(mcpResult.isError, true, 'MCP extraction returned a tool error');
  const mcpText = mcpResult.content.find((item) => item.type === 'text')?.text;
  assert.ok(mcpText, 'MCP extraction did not return text content');
  const mcpExtraction = JSON.parse(mcpText);
  assert.equal(mcpExtraction.schemaVersion, 1);
  assertEntity(mcpExtraction, 'web', 'article', true);
  } else {
    process.stderr.write('MCP tool-call smoke skipped because the authenticated Hanko session is browser-scoped; MCP discovery metadata remains covered.\n');
  }

  await submitExtraction({
    url: 'https://www.iana.org/help/example-domains',
    format: 'json',
    source: 'web',
    type: 'article',
    text: /Example Domains/i,
  });
  await submitExtraction({
    url: 'https://blog.hubspot.com/',
    format: 'json',
    source: 'web',
    type: 'feed',
    text: /HubSpot Blog/i,
  });
  await submitExtraction({
    url: 'https://www.rfc-editor.org/rfc/rfc9110.html',
    format: 'json',
    source: 'web',
    type: 'article',
    text: /HTTP Semantics/i,
  });
  await submitExtraction({
    url: 'https://www.copart.com/lot/52547036/clean-title-2014-bmw-320-i-xdrive-nh-candia',
    format: 'json',
    source: 'web',
    type: 'product',
    text: /2014 BMW 320 I XDRIVE/i,
  });
  await submitExtraction({
    url: 'https://bsky.app/profile/bsky.app/post/3mqcp5qjdfs26',
    format: 'markdown',
    source: 'bluesky',
    type: 'post',
    text: /Post by Bluesky/,
  });
  await submitExtraction({
    url: 'https://bsky.app/profile/bsky.app',
    format: 'json',
    source: 'bluesky',
    type: 'profile',
    text: /"source": "bluesky"/,
  });
  await submitExtraction({
    url: 'https://x.com/Cloudflare',
    format: 'markdown',
    source: 'x',
    type: 'profile',
    text: /Cloudflare/i,
  });
  await submitExtraction({
    url: 'https://x.com/jack/status/20',
    format: 'json',
    source: 'x',
    type: 'post',
    text: /just setting up my twttr/,
  });
  await submitExtraction({
    url: 'https://vimeo.com/286898202?extractor_adapter=browser-1',
    format: 'json',
    source: 'vimeo',
    type: 'video',
    text: /My video/i,
  });
  await submitExtraction({
    url: 'https://open.spotify.com/episode/7makk4oTQel546B0PZlDM5?extractor_adapter=browser-1',
    format: 'json',
    source: 'spotify',
    type: 'audio',
    text: /My Path to Spotify/i,
  });
  await submitExtraction({
    url: 'https://mastodon.social/@trwnh/99664077509711321?extractor_adapter=browser-1',
    format: 'json',
    source: 'mastodon',
    type: 'post',
    text: /Mastodon Flat CSS/i,
  });
  await submitExtraction({
    url: 'https://mastodon.social/@Mastodon',
    format: 'json',
    source: 'mastodon',
    type: 'profile',
    text: /Mastodon/i,
  });
  await submitExtraction({
    url: 'https://meta.discourse.org/latest.rss',
    format: 'json',
    source: 'discourse',
    type: 'feed',
    text: /Discourse/i,
  });
  await submitExtraction({
    url: 'https://www.lennysnewsletter.com/',
    format: 'json',
    source: 'substack',
    type: 'feed',
    text: /Lenny/i,
  });
  await submitExtraction({
    url: 'https://www.tiktok.com/@scout2015/video/6718335390845095173',
    format: 'json',
    source: 'tiktok',
    type: 'post',
    text: /Scramble up ur name/i,
  });
  await submitExtraction({
    url: 'https://www.tiktok.com/@scout2015',
    format: 'json',
    source: 'tiktok',
    type: 'profile',
    text: /"totalLikeCount"/i,
  });
  await submitExtraction({
    url: 'https://www.instagram.com/p/DbbY9pdm6Q2/',
    format: 'json',
    source: 'instagram',
    type: 'post',
    text: /Instagram post/i,
  });
  await submitExtraction({
    url: 'https://www.instagram.com/instagram/',
    format: 'json',
    source: 'instagram',
    type: 'profile',
    text: /"source": "instagram"/,
  });
  await submitExtraction({
    url: 'https://www.allbirds.com/products/mens-cruiser-shadow-blue-natural-white-sole',
    format: 'json',
    source: 'shopify',
    type: 'product',
    text: /Men's Cruiser/,
  });
  await submitExtraction({
    url: 'https://www.allbirds.com/',
    format: 'json',
    source: 'shopify',
    type: 'feed',
    text: /"source": "shopify"/,
  });
  await submitExtraction({
    url: 'https://www.goodamerican.com/en-de/products/always-fits-good-classic-bootcut-jeans-indigo316?extractor_adapter=shopify-routes-v2',
    format: 'json',
    source: 'shopify',
    type: 'product',
    text: /ALWAYS FITS GOOD CLASSIC BOOTCUT JEANS/i,
  });
  await submitExtraction({
    url: 'https://www.goodamerican.com/collections/sweat-sets?extractor_adapter=shopify-routes-v2',
    format: 'json',
    source: 'shopify',
    type: 'feed',
    text: /"feedType": "collection"/,
  });
  await submitExtraction({
    url: 'https://www.goodamerican.com/blogs/good-times?extractor_adapter=shopify-routes-v2',
    format: 'json',
    source: 'web',
    type: 'article',
    text: /Good Times/i,
  });
  await submitExtraction({
    url: 'https://muista.eu/shop/rugs/sunrise-rug/',
    format: 'json',
    source: 'woocommerce',
    type: 'product',
    text: /Handmade Designer Rug.*Sunrise/i,
  });
  await submitExtraction({
    url: 'https://muista.eu/?s=chair&post_type=product',
    format: 'json',
    source: 'woocommerce',
    type: 'feed',
    text: /"query": "chair"/i,
  });
  await submitExtraction({
    url: 'https://www.giant-montabaur.de/de/bikes/city-und-trekking',
    format: 'json',
    source: 'web',
    type: 'feed',
    text: /"feedType": "products"/i,
  });
  await submitExtraction({
    url: 'https://www.giant-montabaur.de/de/dailytour-eplus-3-gts-2022',
    format: 'json',
    source: 'web',
    type: 'product',
    text: /DailyTour E\+ 3 GTS/i,
  });
  await submitExtraction({
    url: 'https://www.amazon.com/dp/B09B8V1LZ3',
    format: 'json',
    source: 'amazon',
    type: 'product',
    text: /Echo Dot/i,
  });
  await submitExtraction({
    url: 'https://www.amazon.com/s?k=mechanical+keyboard&extractor_adapter=browser-1',
    format: 'json',
    source: 'amazon',
    type: 'feed',
    text: /Amazon search: mechanical keyboard/i,
  });
  await submitExtraction({
    url: 'https://apps.apple.com/de/app/chatgpt/id6448311069',
    format: 'json',
    source: 'app-store',
    type: 'product',
    text: /"title": "ChatGPT"/,
  });
  await submitExtraction({
    url: 'https://play.google.com/store/apps/details?id=com.openai.chatgpt',
    format: 'json',
    source: 'google-play',
    type: 'product',
    text: /"title": "ChatGPT"/,
  });
  await submitExtraction({
    url: 'https://news.google.com/search?q=Cloudflare&hl=en-US&gl=US&ceid=US%3Aen',
    format: 'json',
    source: 'google-news',
    type: 'feed',
    text: /"source": "google-news"/,
  });
  await submitExtraction({
    url: 'https://news.ycombinator.com/item?id=1',
    format: 'json',
    source: 'hacker-news',
    type: 'post',
    text: /Y Combinator/i,
  });
  await submitExtraction({
    url: 'https://hn.algolia.com/?query=distributed%20systems&type=story',
    format: 'json',
    source: 'hacker-news',
    type: 'feed',
    text: /"source": "hacker-news"/,
  });
  await submitExtraction({
    url: 'https://en.wikipedia.org/wiki/Alan_Turing',
    format: 'json',
    source: 'wikipedia',
    type: 'article',
    text: /"source": "wikipedia"/,
  });
  await submitExtraction({
    url: 'https://en.wikipedia.org/wiki/Alan_Turing',
    format: 'markdown',
    source: 'wikipedia',
    type: 'article',
    text: /Alan Turing/i,
  });
  await submitExtraction({
    url: 'https://www.reddit.com/r/reddit.com/comments/87/the_downing_street_memo/',
    format: 'json',
    source: 'reddit',
    type: 'post',
    text: /Downing Street Memo/i,
  });
  await submitExtraction({
    url: 'https://www.youtube.com/@Cloudflare',
    format: 'json',
    source: 'youtube',
    type: 'feed',
    text: /"source": "youtube"/,
  });
  const legalRoutes = ['/privacy/', '/legal/', '/terms/'];
  const contentRoutes = [
    ...platformRoutes,
    '/flights/', '/search/',
    '/docs/', '/docs/quickstart/', '/docs/search/', '/docs/social/', '/docs/autocomplete/', '/docs/x/', '/docs/github/', '/docs/news/', '/docs/images/', '/docs/videos/', '/docs/flights/', '/docs/hotels/', '/docs/places/', '/docs/screenshots/', '/docs/finance/', '/docs/mcp/', '/docs/api/', '/docs/authentication/', '/docs/billing/', '/docs/schema/', '/docs/sources/', '/docs/limits/', '/docs/limitations/', '/pricing/', '/contact/',
    '/alternatives/', '/blog/',
    ...alternativePages.map((item) => `/alternatives/${item.slug}/`),
    ...platformArticles.map((item) => `/blog/${item.slug}/`),
  ];
  for (const route of contentRoutes) {
    const unslashed = route.slice(0, -1);
    const canonicalResponse = await page.request.get(`${origin}${unslashed}`, { maxRedirects: 0 });
    assert.equal(canonicalResponse.status(), 308, `${unslashed} does not permanently redirect to its trailing-slash URL`);
    assert.equal(new URL(canonicalResponse.headers().location).pathname, route, `${unslashed} redirects to the wrong canonical path`);
    const response = await page.goto(`${origin}${route}`, { waitUntil: 'networkidle' });
    assert.equal(response?.status(), 200, `${route} returned HTTP ${response?.status()}`);
    await page.locator('h1').waitFor();
    if (route.startsWith('/alternatives/') && route !== '/alternatives/') {
      const provider = alternativePages.find((item) => route === `/alternatives/${item.slug}/`)?.provider;
      assert.ok(provider && (await page.locator('h1').textContent())?.includes(provider), `${route} does not name the competitor in its H1`);
      assert.equal(await page.locator('main a[href^="http"]').count(), 0, `${route} links to a competitor`);
      assert.equal(await page.locator('[data-extractor-choice]').count(), 1, `${route} is missing the webstractor.com value card`);
      assert.equal(await page.locator('[data-provider-choice]').count(), 1, `${route} is missing the provider-fit card`);
      assert.equal(await page.locator('#advantages-heading').count(), 1, `${route} is missing webstractor.com advantages`);
    }
    if (route === '/pricing/') {
      const mainText = await page.locator('main').textContent() || '';
      assert.match(mainText, /10\s*requests \/ day/i, 'Pricing does not explain the anonymous daily allowance');
      assert.match(mainText, /1,000\s*welcome credits/i, 'Pricing does not explain the new-account welcome bonus');
      assert.match(mainText, /\$0\.49\s*\/ 1,000 credits/i, 'Pricing does not use credits as its paid unit');
      assert.match(mainText, /Each extraction, search, finance, or website screenshot request counts as one credit\./i, 'Pricing does not define which features count as one credit');
      assert.doesNotMatch(mainText, /Please test .* with your intended URLs before adding credits\./i, 'Pricing still includes the removed pre-credit testing disclaimer');
      assert.doesNotMatch(mainText, /Contact us if you need help evaluating a specific use case\./, 'Pricing still includes the removed contact sentence');
      const includedItems = await page.locator('section[aria-labelledby="pricing-heading"] ul li').allTextContents()
        .then((items) => items.map((item) => item.trim()));
      assert.ok(includedItems.includes('Extract data from any supported source'), 'Pricing does not describe broad supported-source extraction');
      assert.equal(includedItems.at(-1), '60 API calls per minute', 'Pricing does not show the API limit as the last Included item');
      const freeAccess = page.locator('section[aria-label="Free access"]');
      assert.equal(await freeAccess.locator('article').count(), 2, 'Pricing free access is not split into two cards');
      assert.deepEqual(await freeAccess.locator('article > strong').allTextContents(), ['No account', 'New users'], 'Pricing account labels are incorrect');
      assert.equal(await freeAccess.locator('article > strong').first().evaluate((element) => getComputedStyle(element).color), 'rgb(217, 69, 26)', 'Pricing account labels are not orange');
      assert.equal(await freeAccess.locator('h2').first().evaluate((element) => getComputedStyle(element).fontWeight), '400', 'Pricing request labels should not be bold');
      const getStarted = page.getByRole('link', { name: /Claim 1,000 free credits/i });
      assert.equal(await getStarted.count(), 1, 'Pricing welcome-credit CTA is missing');
      assert.equal(await getStarted.locator('svg').count(), 1, 'Pricing welcome-credit CTA is missing its arrow icon');
      assert.equal(
        await getStarted.locator('svg path').evaluate((element) => getComputedStyle(element).strokeWidth),
        '2.25px',
        'Pricing Get started arrow is too thin',
      );
      assert.equal(await page.getByRole('heading', { name: /Top up exactly|Secure checkout/i }).count(), 0, 'Removed billing detail cards are still present');
      assert.equal(await page.locator('main a[href="/contact/"]').count(), 0, 'Pricing still includes the removed contact link');
      const pricingFaq = page.locator('[data-pricing-faq]');
      assert.equal(await pricingFaq.locator('details').count(), 10, 'Pricing FAQ should contain the selected questions');
      assert.match(mainText, /standard limit is 60 uncached requests per client per minute/i, 'Pricing FAQ does not show the 60-per-minute standard limit');
      assert.match(mainText, /Do all endpoints and features cost the same\?/i, 'Pricing FAQ does not explain consistent endpoint pricing');
      const failedRequestFaq = pricingFaq.locator('details').filter({ hasText: 'Do you charge for failed requests?' });
      await failedRequestFaq.locator('summary').click();
      assert.match(await failedRequestFaq.innerText(), /released when the request fails/i, 'Pricing FAQ does not explain failed-request refunds');
      const monthlyFaq = pricingFaq.locator('details').filter({ hasText: 'Is there a monthly plan?' });
      await monthlyFaq.locator('summary').click();
      assert.equal(await failedRequestFaq.getAttribute('open'), null, 'Opening another pricing FAQ item should close the previous item');
    }
    if (route === '/contact/') {
      assert.equal(await page.locator('form[data-contact-form][action="/api/contact"][method="post"]').count(), 1, 'Contact form is missing');
      assert.equal(await page.locator('input[name="email"][required]').count(), 1, 'Contact email field is not required');
      assert.equal(await page.locator('textarea[name="message"][required]').count(), 1, 'Contact message field is not required');
      assert.equal(await page.locator('input[name="website"]').count(), 1, 'Contact form honeypot is missing');
      const invalidContact = await page.request.post(`${origin}/api/contact`, {
        headers: { Accept: 'application/json', Origin: origin },
        form: { email: 'invalid', topic: 'extraction', message: 'This is long enough to pass the message length check.', website: '' },
      });
      assert.equal(invalidContact.status(), 400, 'Invalid contact submission is not rejected');
      assert.deepEqual((await invalidContact.json()).error?.code, 'invalid_request');
    }
    await assertNoHorizontalOverflow(route);
  }

  // Keep JavaScript disabled so production Turnstile cannot automatically
  // navigate while the locked server response itself is being inspected.
  const legalContext = await browser.newContext({
    javaScriptEnabled: false,
    viewport: { width: 390, height: 844 },
  });
  const legalPage = await legalContext.newPage();
  for (const route of legalRoutes) {
    const unslashed = route.slice(0, -1);
    const canonicalResponse = await legalPage.request.get(`${origin}${unslashed}`, { maxRedirects: 0 });
    assert.equal(canonicalResponse.status(), 308, `${unslashed} does not permanently redirect to its trailing-slash URL`);
    assert.equal(new URL(canonicalResponse.headers().location).pathname, route, `${unslashed} redirects to the wrong canonical legal path`);
    const response = await legalPage.goto(`${origin}${route}`, { waitUntil: 'domcontentloaded' });
    assert.equal(response?.status(), 200, `${route} returned HTTP ${response?.status()}`);
    assert.match(await legalPage.locator('meta[name="robots"]').getAttribute('content') || '', /noindex/, `${route} is missing its noindex meta directive`);
    assert.match(response?.headers()['x-robots-tag'] || '', /noindex/, `${route} is missing its X-Robots-Tag header`);
    assert.match(response?.headers()['cache-control'] || '', /no-store/, `${route} can be cached before or after verification`);
    assert.equal(await legalPage.locator('link[rel="alternate"][type="text/markdown"]').count(), 0, `${route} advertises an agent Markdown representation`);
    assert.equal(await legalPage.locator('[data-legal-gate]').count(), 1, `${route} does not require Turnstile`);
    assert.equal(await legalPage.locator('main article').count(), 0, `${route} renders legal information before verification`);
    assert.doesNotMatch(await legalPage.locator('html').textContent() || '', /Eyloo GmbH|DE350377015|HRB 28282|Im Hemchen/, `${route} leaks protected operator information`);
    assert.equal(await legalPage.locator('form[data-legal-gate-form][action="/api/legal-access"][method="post"]').count(), 1, `${route} has no server-side verification form`);
    assert.equal(await legalPage.locator('.cf-turnstile[data-action="legal_access"]').count(), 1, `${route} has no legal-access Turnstile widget`);
    assert.equal(await legalPage.locator('[data-legal-gate-form] button[type="submit"]').count(), 0, `${route} still requires a redundant Continue click`);
    assert.equal(await legalPage.locator('input[name="next"]').getAttribute('value'), route, `${route} has the wrong post-verification destination`);
    assert.ok(await legalPage.locator('main').evaluate((element) => element.scrollWidth <= document.documentElement.clientWidth), `${route} overflows on mobile`);
  }
  await legalContext.close();

  const rejectedLegalAccess = await page.request.post(`${origin}/api/legal-access`, {
    form: { next: '/legal/', 'cf-turnstile-response': 'invalid-smoke-token' },
    headers: { Origin: origin },
    maxRedirects: 0,
  });
  assert.equal(rejectedLegalAccess.status(), 303, 'Invalid Turnstile token does not return to the legal gate');
  assert.equal(new URL(rejectedLegalAccess.headers().location).pathname, '/legal/', 'Invalid Turnstile redirect leaves the legal routes');
  assert.equal(new URL(rejectedLegalAccess.headers().location).searchParams.get('gate'), 'failed', 'Invalid Turnstile redirect does not expose a safe retry state');

  for (const route of platformRoutes) {
    const platform = platformPageList.find((item) => route === `/${item.slug}/`);
    const response = await page.goto(`${origin}${route}`, { waitUntil: 'networkidle' });
    assert.equal(response?.status(), 200, `${route} returned HTTP ${response?.status()}`);
    assert.ok(platform, `${route} has no platform configuration`);
    assert.equal(await page.title(), platform.title, `${route} has the wrong SEO title`);
    assert.match(await page.title(), /\bFree\b/, `${route} does not advertise the free preview in its SEO title`);
    assert.equal((await page.locator('h1').textContent())?.trim(), platform.headline, `${route} has the wrong search-focused H1`);
    assert.match(platform.headline, /Scraper - Extract/, `${route} H1 does not match scraper search intent`);
    assert.equal(await page.locator('#capabilities-heading').count(), 1, `${route} is missing its capabilities section`);
    assert.equal(await page.locator('[data-capability-card] li').count(), platform.capabilities.length, `${route} has an incomplete capability card`);
    assert.equal(await page.locator('[data-platform-playground] form[action="/api/extract"][method="get"]').count(), 1, `${route} is missing its live playground`);
    if (platform.slug === 'x') {
      assert.equal(await page.locator('[data-x-mode]').count(), 2, '/x/ does not expose URL and exact-handle modes');
      assert.deepEqual(await page.locator('[data-x-mode]').allTextContents(), ['URL', 'Exact handle']);
      await page.locator('[data-x-mode="profile"]').click();
      assert.equal(await page.locator('[data-x-endpoint]').textContent(), '/v1/x/users');
      assert.equal(await page.locator('[data-x-feed-controls]').count(), 0, '/x/ still renders retired post-search controls');
    }
    assert.equal(await page.locator('[data-code-tab]').count(), 3, `${route} is missing curl, Node, or Python examples`);
    assert.equal(await page.locator('[data-code-panel]').count(), 3, `${route} is missing a code panel`);
    assert.equal(await page.locator('#faq-heading').count(), 1, `${route} is missing its FAQ`);
    const structuredData = JSON.parse(await page.locator('script[type="application/ld+json"]').textContent() || '{}');
    const graphTypes = structuredData['@graph']?.map((item) => item['@type']) ?? [];
    assert.ok(graphTypes.includes('HowTo'), `${route} is missing HowTo structured data`);
    assert.ok(graphTypes.includes('FAQPage'), `${route} is missing FAQ structured data`);
  }

  // Exercise the reusable platform playground itself, including capability
  // presets and both public output formats, against production.
  await page.goto(`${origin}/woocommerce/`, { waitUntil: 'networkidle' });
  const platformInput = page.locator('[data-playground-input]');
  const platformForm = page.locator('[data-playground-form]');
  assert.match(await platformInput.inputValue(), /^https:\/\//);
  const searchPreset = page.locator('[data-example-url]').filter({ hasText: 'Store search' });
  await searchPreset.click();
  assert.match(await platformInput.inputValue(), /[?&]s=chair/);
  await platformForm.locator('input[value="json"]').check();
  const platformJsonResponse = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return url.pathname === '/api/extract' && url.searchParams.get('format') === 'json' && url.searchParams.get('url')?.includes('muista.eu');
  });
  await platformForm.locator('button[type="submit"]').click({ force: true });
  assert.equal((await platformJsonResponse).status(), 200, 'Platform JSON playground request failed');
  await page.locator('[data-playground-result]:not([hidden])').waitFor();
  await page.waitForFunction(() => document.querySelector('[data-playground-output]')?.textContent?.includes('"source": "woocommerce"'));
  assert.match(await page.locator('[data-playground-output]').textContent() || '', /"source": "woocommerce"/);
  assert.match(await page.locator('[data-playground-raw]').getAttribute('href') || '', /format=json/);
  await page.locator('[data-example-url]').filter({ hasText: 'Product details' }).click();
  await platformForm.locator('input[value="markdown"]').check();
  const platformMarkdownResponse = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return url.pathname === '/api/extract' && url.searchParams.get('format') === 'markdown' && url.searchParams.get('url')?.includes('sunrise-rug');
  });
  await platformForm.locator('button[type="submit"]').click({ force: true });
  assert.equal((await platformMarkdownResponse).status(), 200, 'Platform Markdown playground request failed');
  await page.waitForFunction(() => /Handmade Designer Rug/i.test(document.querySelector('[data-playground-output]')?.textContent || ''));
  assert.match(await page.locator('[data-playground-output]').textContent() || '', /Handmade Designer Rug/i);
  assert.match(await page.locator('[data-playground-raw]').getAttribute('href') || '', /format=markdown/);
  await page.locator('[data-code-tab="node"]').click();
  assert.equal(await page.locator('[data-code-panel="node"]').getAttribute('hidden'), null, 'Node code example did not open');
  assert.match(await page.locator('[data-code-panel="node"]').textContent() || '', /URLSearchParams/);

  // The flight page is a dedicated public playground, not a URL extractor.
  // Reuse the flight query warmed above so this production UI check remains
  // deterministic and does not add extra upstream work.
  await page.goto(`${origin}/flights/`, { waitUntil: 'networkidle' });
  const flightPlayground = page.locator('[data-flight-playground]');
  assert.equal(await flightPlayground.locator('form[action="/api/flights"][method="get"]').count(), 1, 'Flight page is missing its search playground');
  await flightPlayground.locator('input[name="origin"]').fill('BER');
  await flightPlayground.locator('input[name="destination"]').fill('JFK');
  await flightPlayground.locator('input[name="departure"]').fill('2026-11-18');
  await flightPlayground.locator('input[name="return"]').fill('2026-11-25');
  await flightPlayground.locator('select[name="currency"]').selectOption('EUR');
  await flightPlayground.locator('input[name="format"][value="json"]').check();
  const flightPlaygroundResponse = page.waitForResponse((response) => {
    const url = new URL(response.url());
    return url.pathname === '/api/flights' && url.searchParams.get('origin') === 'BER'
      && url.searchParams.get('destination') === 'JFK' && url.searchParams.get('departure') === '2026-11-18'
      && url.searchParams.get('return') === '2026-11-25' && url.searchParams.get('format') === 'json';
  });
  await flightPlayground.locator('button[type="submit"]').click({ force: true });
  assert.equal((await flightPlaygroundResponse).status(), 200, 'Flight playground JSON request failed');
  await page.waitForFunction(() => /"source":\s*"flight-search"/.test(document.querySelector('[data-flight-output]')?.textContent || ''));
  assert.match(await flightPlayground.locator('[data-flight-raw]').getAttribute('href') || '', /format=json/);
  await assertNoHorizontalOverflow('flight playground');

  const sitemapResponse = await page.request.get(`${origin}/sitemap.xml`);
  assert.equal(sitemapResponse.status(), 200, '/sitemap.xml is unavailable');
  assert.match(sitemapResponse.headers()['content-type'] || '', /^application\/xml/i);
  const sitemap = await sitemapResponse.text();
  const expectedSitemapUrls = 30 + platformPageList.length + alternativePages.length + platformArticles.length;
  assert.equal((sitemap.match(/<loc>/g) || []).length, expectedSitemapUrls, 'Sitemap does not contain every public page');
  for (const route of contentRoutes) {
    assert.ok(sitemap.includes(`${origin}${route}`), `${route} is missing from sitemap.xml`);
  }
  for (const route of legalRoutes) assert.ok(!sitemap.includes(`${origin}${route}`), `${route} must be excluded from sitemap.xml`);

  const robotsResponse = await page.request.get(`${origin}/robots.txt`);
  assert.equal(robotsResponse.status(), 200, '/robots.txt is unavailable');
  const robots = await robotsResponse.text();
  for (const route of legalRoutes) assert.ok(robots.includes(`Disallow: ${route}`), `${route} is not disallowed in robots.txt`);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${origin}/`, { waitUntil: 'networkidle' });
  assert.equal(await page.locator('main h1').first().innerText(), 'What’s happening, in public.', 'Mobile homepage headline is incorrect');
  await assertNoHorizontalOverflow('mobile observe homepage');
  const mobileFeedPositions = await page.locator('[data-source="model"] .feed-item').evaluateAll((items) => items.slice(0, 2).map((item) => item.getBoundingClientRect().top));
  assert.ok(mobileFeedPositions.length === 2 && mobileFeedPositions[1] > mobileFeedPositions[0], 'Mobile feed items are not stacked vertically');
  assert.equal(await page.locator('[data-source="github"]').isVisible(), true, 'GitHub signal lane is hidden on mobile');
  assert.equal(await page.locator('[data-source="x"] [data-control]').count(), 0, 'Mobile X card exposes a competing per-card control');
  assert.equal(await page.locator('[data-trend-mode]').count(), 3, 'Mobile global discovery modes are incomplete');
  assert.equal(await page.locator('[data-trend-mode="rising"]').isVisible(), true, 'Mobile Rising control is hidden');
  assert.equal(await page.locator('[data-trend-window]').count(), 3, 'Mobile global trend windows are incomplete');
  assert.equal(await page.locator('[data-trend-window="24h"]').isVisible(), true, 'Mobile 24-hour control is hidden');
  assert.equal(await page.locator('[data-source="security-advisories"] [data-control]').count(), 6, 'Mobile security controls are incomplete');
  assert.deepEqual(await page.locator('.observe-nav a').allTextContents(), ['Now', 'Models', 'Security', 'API']);

  await page.goto(`${origin}/amazon/`, { waitUntil: 'networkidle' });
  await assertNoHorizontalOverflow('mobile platform page');
  assert.equal(await page.locator('[data-platform-playground]').count(), 1, 'Mobile platform page lost its playground');
  await page.goto(`${origin}/flights/`, { waitUntil: 'networkidle' });
  await assertNoHorizontalOverflow('mobile flight playground');
  assert.equal(await page.locator('[data-flight-playground]').count(), 1, 'Mobile flight page lost its flight playground');

  assert.deepEqual(browserErrors, [], `Chromium reported errors:\n${browserErrors.join('\n')}`);
  process.stdout.write('Chromium production smoke passed: Observe social signals, GitHub trends, site-restricted web search, news, image, creator video, hotels, place/map, stock search, market movers, finance; MCP; extraction adapters; alternatives; all platform articles; gated legal pages; sitemap.xml; docs; pricing; contact; and desktop/mobile layouts.\n');
} finally {
  await mcpClient.close().catch(() => {});
  await anonymousContext.close();
  await context.close();
  await browser.close();
}
