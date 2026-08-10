import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';

const productionOrigin = (process.env.EXTRACTOR_ORIGIN || 'https://webstractor.com').replace(/\/$/, '');
const loginOrigin = (process.env.EXTRACTOR_LOGIN_ORIGIN || 'http://127.0.0.1:4325').replace(/\/$/, '');

async function readCredentials() {
  let source = '';
  for await (const chunk of process.stdin) source += chunk;
  const credentials = JSON.parse(source);
  assert.equal(typeof credentials.email, 'string', 'An email is required on stdin.');
  assert.equal(typeof credentials.password, 'string', 'A password is required on stdin.');
  return credentials;
}

async function runBrowserSmoke({ apiKey, hankoSession, serviceSubject }) {
  await new Promise((resolve, reject) => {
    const child = spawn('bun', ['run', 'test:smoke:browser'], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        ...(apiKey ? { EXTRACTOR_API_KEY: apiKey } : {}),
        ...(hankoSession ? { EXTRACTOR_HANKO_SESSION: hankoSession } : {}),
        ...(serviceSubject ? { EXTRACTOR_SERVICE_SUBJECT: serviceSubject } : {}),
        EXTRACTOR_ORIGIN: productionOrigin,
        EXTRACTOR_SMOKE_ALLOW_EXHAUSTED_ANONYMOUS_QUOTA: '1',
      },
      stdio: ['ignore', 'inherit', 'inherit'],
    });
    child.once('error', reject);
    child.once('exit', (code, signal) => {
      if (code === 0) resolve();
      else reject(new Error(`Chromium smoke exited with ${signal ? `signal ${signal}` : `code ${code}`}.`));
    });
  });
}

const credentials = await readCredentials();
const browser = await chromium.launch({ headless: true });
let productionContext;
let productionPage;
let temporaryKey;

try {
  const loginContext = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const loginPage = await loginContext.newPage();
  await loginPage.goto(`${loginOrigin}/login/`, { waitUntil: 'networkidle' });

  const auth = loginPage.locator('hanko-auth');
  const email = auth.locator('input[type="email"]');
  await email.waitFor({ state: 'visible', timeout: 20_000 });
  await email.fill(credentials.email);
  await auth.locator('button[type="submit"]').filter({ hasText: 'Continue' }).click();

  const password = auth.locator('input[type="password"]');
  const passwordMethod = auth.locator('button').filter({ hasText: /^Password$/ });
  await passwordMethod.waitFor({ state: 'visible', timeout: 20_000 });
  await passwordMethod.click();
  await password.waitFor({ state: 'visible', timeout: 20_000 });
  await password.fill(credentials.password);
  await auth.locator('button[type="submit"]').filter({ hasText: /sign in|continue/i }).first().click();
  await loginPage.waitForURL(/\/dashboard\/?(?:\?.*)?$/, { timeout: 30_000 });

  const sessionCookie = (await loginContext.cookies()).find((cookie) => cookie.name === 'hanko');
  assert.ok(sessionCookie?.value, 'Hanko did not create an authenticated session cookie.');
  await loginContext.close();

  productionContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await productionContext.route('https://api.pirsch.io/**', (route) => route.fulfill({ status: 204 }));
  await productionContext.addCookies([{
    name: 'hanko',
    value: sessionCookie.value,
    domain: new URL(productionOrigin).hostname,
    path: '/',
    httpOnly: false,
    secure: true,
    sameSite: 'Lax',
    expires: sessionCookie.expires,
  }]);

  productionPage = await productionContext.newPage();
  const dashboardResponse = await productionPage.goto(`${productionOrigin}/dashboard/`, { waitUntil: 'networkidle' });
  assert.equal(dashboardResponse?.status(), 200, 'The authenticated production dashboard did not return HTTP 200.');
  assert.match(await productionPage.title(), /^Dashboard — Webstractor$/, 'The production dashboard title is incorrect.');
  assert.equal(await productionPage.locator('main h1').innerText(), 'Dashboard');
  const balance = (await productionPage.locator('.dashboard-balance').innerText()).trim();
  assert.match(balance, /^\d[\d,]*$/, 'The production dashboard did not render a remote credit balance.');
  const activeKeyRows = await productionPage.locator('[data-key-id]').count();
  assert.equal(await productionPage.locator('[data-key-count]').innerText(), String(activeKeyRows), 'The dashboard API-key counter is stale.');
  assert.match(await productionPage.locator('[data-key-count]').locator('..').innerText(), new RegExp(`^${activeKeyRows}\\s*/\\s*3 active$`), 'The dashboard does not show the three-key account limit.');
  assert.equal(await productionPage.locator('[data-create-key-control]').getAttribute('data-max-keys'), '3');
  assert.equal(await productionPage.locator('[data-create-key]').isDisabled(), activeKeyRows >= 3, 'The Create key disabled state does not match the active-key count.');
  process.stdout.write(`Authenticated dashboard passed with a remote balance (${balance} credits).\n`);

  const keyResult = await productionPage.evaluate(async () => {
    const response = await fetch('/api/account/keys', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Production smoke — temporary' }),
    });
    return { status: response.status, body: await response.json() };
  });
  if (keyResult.status === 201) {
    assert.equal(typeof keyResult.body?.apiKey, 'string');
    temporaryKey = { id: keyResult.body.id, secret: keyResult.body.apiKey };
    process.stdout.write('Temporary production smoke key created.\n');
  } else {
    assert.equal(keyResult.status, 409, keyResult.body?.error || 'Could not create the temporary production smoke key.');
    assert.match(keyResult.body?.error || '', /at most 3 active API keys/i);
    process.stdout.write('Three user API keys are already active; the smoke will preserve them without changing them.\n');
  }

  if (process.env.EXTRACTOR_SKIP_CHECKOUT !== '1') {
    const checkout = await productionPage.evaluate(async () => {
      const response = await fetch('/api/billing/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amountCents: 1000 }),
      });
      return { status: response.status, body: await response.json() };
    });
    assert.equal(checkout.status, 201, checkout.body?.error || 'Could not create the production checkout smoke session.');
    assert.equal(checkout.body?.credits, 20_408);
    const checkoutUrl = new URL(checkout.body.url);
    assert.equal(checkoutUrl.protocol, 'https:');
    const checkoutPage = await productionContext.newPage();
    const checkoutResponse = await checkoutPage.goto(checkoutUrl.href, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    assert.ok(checkoutResponse && checkoutResponse.status() < 400, `Hosted checkout returned HTTP ${checkoutResponse?.status()}.`);
    assert.ok(await checkoutPage.locator('body').innerText(), 'Hosted checkout rendered an empty page.');
    await checkoutPage.close();
    process.stdout.write(`Checkout session loaded on ${checkoutUrl.hostname}; no payment details were entered or submitted.\n`);
  }

  const serviceToken = process.env.LLMBASE_SERVICE_TOKEN?.trim();
  if (process.env.EXTRACTOR_SKIP_BROWSER_SMOKE !== '1') {
    await runBrowserSmoke(serviceToken ? {
      apiKey: serviceToken,
      serviceSubject: 'v1.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA',
    } : {
      apiKey: temporaryKey?.secret,
      hankoSession: sessionCookie.value,
    });
  }
} finally {
  if (temporaryKey && productionPage && !productionPage.isClosed()) {
    const revoked = await productionPage.evaluate(async (id) => {
      const response = await fetch('/api/account/keys', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      return response.status;
    }, temporaryKey.id).catch(() => 0);
    assert.equal(revoked, 204, 'The temporary production smoke key could not be revoked.');
    process.stdout.write('Temporary production smoke key revoked.\n');
  }
  await productionContext?.close().catch(() => {});
  await browser.close();
}
