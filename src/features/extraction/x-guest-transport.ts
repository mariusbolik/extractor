import { ExtractionError } from '@webstractor/core';

const SESSION_ID = 'default';
const SESSION_TTL_SECONDS = 2 * 60 * 60 + 45 * 60;
const REFRESH_MARGIN_SECONDS = 60;
const DEFAULT_RETRY_SECONDS = 60;
const X_API_ORIGIN = 'https://api.x.com';

// This identifies X's anonymous web client. It is public application metadata,
// not a user credential, API subscription, or copied browser session.
const X_GUEST_BEARER = 'Bearer AAAAAAAAAAAAAAAAAAAAANRILgAAAAAAnNwIzUejRCOuH5E6I8xnZz4puTs%3D1Zv7ttfk8LF81IUq16cHjhLTvJu4FA33AGWWjCpTnA';
const X_USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36';

type GuestSession = {
  guestToken: string;
  expiresAt: number;
  blockedUntil: number | null;
};

type GuestSessionRow = {
  guest_token: string;
  expires_at: number;
  blocked_until: number | null;
};

const memorySessions = new WeakMap<object, GuestSession>();
const refreshes = new WeakMap<object, Promise<GuestSession>>();

function nowSeconds(): number {
  return Math.floor(Date.now() / 1000);
}

function guestHeaders(guestToken?: string): Headers {
  const headers = new Headers({
    Accept: '*/*',
    'Accept-Language': 'en',
    Authorization: X_GUEST_BEARER,
    'Cache-Control': 'no-cache',
    'Content-Type': 'application/json',
    DNT: '1',
    Origin: 'https://x.com',
    Pragma: 'no-cache',
    Referer: 'https://x.com/home',
    'Sec-Fetch-Dest': 'empty',
    'Sec-Fetch-Mode': 'cors',
    'Sec-Fetch-Site': 'same-site',
    'User-Agent': X_USER_AGENT,
    'sec-ch-ua': '"Chromium";v="139", "Not;A=Brand";v="99"',
    'sec-ch-ua-mobile': '?0',
    'sec-ch-ua-platform': '"Windows"',
    'x-twitter-active-user': 'yes',
    'x-twitter-client-language': 'en',
  });
  if (guestToken) {
    const csrf = crypto.randomUUID().replaceAll('-', '');
    headers.set('Cookie', [
      `guest_id_ads=v1%3A${guestToken}`,
      `guest_id_marketing=v1%3A${guestToken}`,
      `guest_id=v1%3A${guestToken}`,
      `ct0=${csrf}`,
    ].join('; '));
    headers.set('x-csrf-token', csrf);
    headers.set('x-guest-token', guestToken);
  }
  return headers;
}

async function storedSession(db: D1Database): Promise<GuestSession | null> {
  const row = await db.prepare(
    'SELECT guest_token, expires_at, blocked_until FROM x_guest_sessions WHERE id = ? LIMIT 1',
  ).bind(SESSION_ID).first<GuestSessionRow>();
  if (!row?.guest_token || !Number.isFinite(row.expires_at)) return null;
  return {
    guestToken: row.guest_token,
    expiresAt: Number(row.expires_at),
    blockedUntil: row.blocked_until === null ? null : Number(row.blocked_until),
  };
}

async function activateSession(db: D1Database, upstreamFetch: typeof fetch): Promise<GuestSession> {
  const response = await upstreamFetch(`${X_API_ORIGIN}/1.1/guest/activate.json`, {
    method: 'POST',
    headers: guestHeaders(),
    body: '',
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    throw new ExtractionError('upstream_error', 'X could not start anonymous public access.', 502);
  }
  let payload: Record<string, unknown>;
  try {
    payload = await response.json() as Record<string, unknown>;
  } catch {
    throw new ExtractionError('upstream_error', 'X returned an invalid anonymous session.', 502);
  }
  const guestToken = typeof payload.guest_token === 'string' ? payload.guest_token : '';
  if (!guestToken) {
    throw new ExtractionError('upstream_error', 'X returned an invalid anonymous session.', 502);
  }

  const now = nowSeconds();
  const session: GuestSession = {
    guestToken,
    expiresAt: now + SESSION_TTL_SECONDS,
    blockedUntil: null,
  };
  await db.prepare(`INSERT INTO x_guest_sessions
    (id, guest_token, expires_at, blocked_until, updated_at)
    VALUES (?, ?, ?, NULL, ?)
    ON CONFLICT(id) DO UPDATE SET
      guest_token = excluded.guest_token,
      expires_at = excluded.expires_at,
      blocked_until = NULL,
      updated_at = excluded.updated_at`)
    .bind(SESSION_ID, session.guestToken, session.expiresAt, now)
    .run();
  memorySessions.set(db as object, session);
  return session;
}

async function guestSession(db: D1Database, upstreamFetch: typeof fetch): Promise<GuestSession> {
  const key = db as object;
  const now = nowSeconds();
  const memory = memorySessions.get(key);
  if (memory && memory.expiresAt > now + REFRESH_MARGIN_SECONDS) return memory;

  const refreshing = refreshes.get(key);
  if (refreshing) return refreshing;

  const promise = (async () => {
    const stored = await storedSession(db);
    if (stored && stored.expiresAt > nowSeconds() + REFRESH_MARGIN_SECONDS) {
      memorySessions.set(key, stored);
      return stored;
    }
    return activateSession(db, upstreamFetch);
  })().finally(() => refreshes.delete(key));
  refreshes.set(key, promise);
  return promise;
}

function rateLimitReset(response: Response): number {
  const now = nowSeconds();
  const reset = Number(response.headers.get('x-rate-limit-reset'));
  if (Number.isFinite(reset) && reset > now) return Math.floor(reset);
  const retryAfter = Number(response.headers.get('Retry-After'));
  return now + (Number.isFinite(retryAfter) && retryAfter > 0 ? Math.ceil(retryAfter) : DEFAULT_RETRY_SECONDS);
}

async function recordRateLimit(db: D1Database, session: GuestSession, response: Response): Promise<number> {
  const blockedUntil = rateLimitReset(response);
  const updated = { ...session, blockedUntil };
  memorySessions.set(db as object, updated);
  await db.prepare(`UPDATE x_guest_sessions
    SET blocked_until = ?, updated_at = ?
    WHERE id = ? AND guest_token = ?`)
    .bind(blockedUntil, nowSeconds(), SESSION_ID, session.guestToken)
    .run();
  return blockedUntil;
}

async function invalidateSession(db: D1Database, session: GuestSession): Promise<void> {
  memorySessions.delete(db as object);
  await db.prepare('DELETE FROM x_guest_sessions WHERE id = ? AND guest_token = ?')
    .bind(SESSION_ID, session.guestToken)
    .run();
}

function blockedResponse(blockedUntil: number): Response {
  const retryAfter = Math.max(1, blockedUntil - nowSeconds());
  return Response.json(
    { errors: [{ message: 'Anonymous X access is temporarily rate limited.' }] },
    { status: 429, headers: { 'Cache-Control': 'no-store', 'Retry-After': String(retryAfter) } },
  );
}

/** Fixed first-party X GraphQL transport with a globally shared anonymous D1 session. */
export function createXGuestFetcher(db: D1Database, upstreamFetch: typeof fetch = fetch): typeof fetch {
  return async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input.toString());
    if (url.origin !== X_API_ORIGIN || !url.pathname.startsWith('/graphql/')) {
      throw new TypeError('The X guest transport only accepts fixed api.x.com GraphQL requests.');
    }

    let session = await guestSession(db, upstreamFetch);
    if (session.blockedUntil && session.blockedUntil > nowSeconds()) {
      return blockedResponse(session.blockedUntil);
    }

    const request = (): Promise<Response> => {
      const headers = new Headers(init?.headers);
      for (const [name, value] of guestHeaders(session.guestToken)) headers.set(name, value);
      return upstreamFetch(url, { ...init, method: 'GET', headers });
    };

    let response = await request();
    if (response.status === 401 || response.status === 403) {
      await invalidateSession(db, session);
      session = await guestSession(db, upstreamFetch);
      response = await request();
    }
    if (response.status === 429) {
      const blockedUntil = await recordRateLimit(db, session, response);
      const output = new Response(response.body, response);
      if (!output.headers.has('Retry-After')) {
        output.headers.set('Retry-After', String(Math.max(1, blockedUntil - nowSeconds())));
      }
      return output;
    }
    return response;
  };
}
