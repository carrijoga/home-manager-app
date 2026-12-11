/**
 * Fase 4 (auth) — sessão em memória, refresh/logout com CSRF, SignalR, resetClientState,
 * isolamento entre usuários, returnUrl local e remoção de tokens da URL.
 *
 * Roda com `npm run test:auth-session` (tsx, sem framework). `config.ts` recebe
 * `VITE_DATA_MODE=api` por `globalThis.__NINHO_TEST_ENV__`, então `authService` roda no modo API
 * real contra um `fetch` simulado. Poucas asserções de código-fonte complementam (hooks React).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import * as signalR from '@microsoft/signalr';
import ts from 'typescript';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => fs.readFileSync(path.join(rootDir, rel), 'utf8').replace(/\r\n/g, '\n');

// ── Ambiente de navegador simulado (antes de importar os módulos) ──────────────

class MemoryStorage {
  private map = new Map<string, string>();
  writes: Array<[string, string]> = [];
  get length() {
    return this.map.size;
  }
  key(i: number) {
    return [...this.map.keys()][i] ?? null;
  }
  getItem(k: string) {
    return this.map.has(k) ? (this.map.get(k) as string) : null;
  }
  setItem(k: string, v: string) {
    this.writes.push([k, String(v)]);
    this.map.set(k, String(v));
  }
  removeItem(k: string) {
    this.map.delete(k);
  }
  clear() {
    this.map.clear();
  }
  values() {
    return [...this.map.values()];
  }
}

const localStore = new MemoryStorage();
const sessionStore = new MemoryStorage();

class FakeWindow extends EventTarget {
  location = { href: 'https://app.test/', search: '', pathname: '/', hash: '' };
  history = {
    state: { usr: null, key: 'k1', idx: 0 } as unknown,
    replaceCalls: 0,
    replaceState: (state: unknown, _title: string, url: string) => {
      this.history.state = state;
      this.history.replaceCalls++;
      this.setUrl(new URL(url, this.location.href).toString());
    },
  };
  localStorage = localStore;
  sessionStorage = sessionStore;
  setUrl(href: string) {
    const u = new URL(href);
    this.location = { href: u.toString(), search: u.search, pathname: u.pathname, hash: u.hash };
  }
}
const win = new FakeWindow();
Object.assign(globalThis, {
  window: win,
  localStorage: localStore,
  sessionStorage: sessionStore,
  // config.ts lê isto fora do Vite: authService roda no modo API real.
  __NINHO_TEST_ENV__: { VITE_DATA_MODE: 'api' },
});

let expiredEvents = 0;
win.addEventListener('auth:session-expired', () => expiredEvents++);

// ── fetch simulado ─────────────────────────────────────────────────────────────

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
  credentials?: string;
}
let calls: Call[] = [];
type Handler = (call: Call) => Promise<Response> | Response;
let handler: Handler = () => new Response(null, { status: 500 });

globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
  const call: Call = {
    url: String(input),
    method: init.method ?? 'GET',
    headers: { ...(init.headers as Record<string, string>) },
    body: init.body,
    credentials: init.credentials,
  };
  calls.push(call);
  return handler(call);
}) as typeof fetch;

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
const isoIn = (ms: number) => new Date(Date.now() + ms).toISOString();
const makeJwt = (payload: Record<string, unknown>) => {
  const h = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const p = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${h}.${p}.sig`;
};
const refreshCalls = () => calls.filter((c) => c.url.endsWith('/api/auth/refresh'));
const deferred = () => {
  let resolve!: (r: Response) => void;
  const promise = new Promise<Response>((r) => (resolve = r));
  return { promise, resolve };
};

const authSession = await import('@/services/api/authSession');
const { httpClient, getFreshAccessToken, storeAuthTokenResponse, CSRF_HEADER } = await import(
  '@/services/api/httpClient'
);
const hubs = await import('@/services/api/hubConnections');
const clientState = await import('@/services/clientState');
const { toSafeLocalPath } = await import('@/lib/safeRedirect');
const urlSecrets = await import('@/lib/urlSecrets');
const { readQueryParam, stripQueryParams } = urlSecrets;
const authService = await import('@/services/authService');
const { getCurrentLanguage } = await import('@/i18n/language');
const { getErrorMessageByCode } = await import('@/i18n/errors');
const { translateUiKey } = await import('@/i18n/locales');
const pendingInvite = await import('@/lib/pendingInvite');
const { toSafeAttachmentUrl } = await import('@/lib/safeUrl');
const { resolveDataMode, resolveEnvironment } = await import('@/services/api/config');
const {
  AuthTokenResponseSchema,
  LoginRequestSchema,
  ResetPasswordRequestSchema,
  RegisterRequestSchema,
} = await import('@/schemas/auth');
const { changePasswordSchema } = await import('@/schemas/settingsSchemas');
const { isEmailVerificationRequiredError } = await import('@/lib/emailVerification');
const uploadValidation = await import('@/lib/uploadValidation');
const settingsService = await import('@/services/settingsService');
const shoppingService = await import('@/services/shoppingService');
const { ApiError } = await import('@/services/api/httpClient');

function noTokenInStorage(...tokens: string[]) {
  for (const store of [localStore, sessionStore]) {
    for (const value of store.values()) {
      for (const token of tokens) assert.ok(!value.includes(token), `token "${token}" found in storage`);
    }
    for (const [key, value] of store.writes) {
      assert.ok(!/token/i.test(key) || key === pendingInvite.PENDING_INVITE_TOKEN_KEY, `storage write to ${key}`);
      for (const token of tokens) assert.ok(!value.includes(token), `token "${token}" written to storage`);
    }
  }
}

function freshState() {
  clientState.resetClientState();
  calls = [];
  expiredEvents = 0;
  localStore.writes = [];
  sessionStore.writes = [];
}

let failures = 0;
async function check(name: string, fn: () => void | Promise<void>) {
  freshState();
  try {
    await fn();
    console.log(`[PASS] ${name}`);
  } catch (err) {
    failures++;
    console.error(`[FAIL] ${name}`, err);
  }
}

// ── Sessão em memória ──────────────────────────────────────────────────────────

await check('legacy ninho_* token keys are removed from localStorage and sessionStorage', () => {
  localStore.setItem('ninho_access_token', 'OLD-A');
  localStore.setItem('ninho_refresh_token', 'OLD-R');
  sessionStore.setItem('ninho_access_token', 'OLD-A');
  localStore.setItem('ninho-theme', 'dark');
  authSession.removeLegacyTokens();
  assert.equal(localStore.getItem('ninho_access_token'), null);
  assert.equal(localStore.getItem('ninho_refresh_token'), null);
  assert.equal(sessionStore.getItem('ninho_access_token'), null);
  assert.equal(localStore.getItem('ninho-theme'), 'dark', 'device preference must survive');
});

await check('login response goes to memory only; body refreshToken is ignored', () => {
  const ok = storeAuthTokenResponse({
    accessToken: 'ACCESS-LOGIN',
    accessTokenExpiresAtUtc: isoIn(15 * 60_000),
    refreshToken: 'REFRESH-IN-BODY',
  });
  assert.ok(ok);
  assert.equal(authSession.getAccessToken(), 'ACCESS-LOGIN');
  assert.ok((authSession.getAccessTokenExpiresAt() ?? 0) > Date.now());
  noTokenInStorage('ACCESS-LOGIN', 'REFRESH-IN-BODY');
});

await check('token response schema: requires accessToken, expiry from body or JWT exp', () => {
  assert.equal(AuthTokenResponseSchema.safeParse({ refreshToken: 'x' }).success, false);
  assert.equal(authSession.parseAuthTokenResponse({ accessToken: '' }), null);
  const exp = Math.floor(Date.now() / 1000) + 600;
  const payload = Buffer.from(JSON.stringify({ exp })).toString('base64url');
  const parsed = authSession.parseAuthTokenResponse({ accessToken: `h.${payload}.s` });
  assert.equal(parsed?.expiresAtMs, exp * 1000);
  const withBody = authSession.parseAuthTokenResponse({
    accessToken: `h.${payload}.s`,
    accessTokenExpiresAtUtc: '2030-01-01T00:00:00Z',
  });
  assert.equal(withBody?.expiresAtMs, Date.parse('2030-01-01T00:00:00Z'));
});

await check('Bearer comes from the in-memory token', async () => {
  storeAuthTokenResponse({ accessToken: 'ACCESS-1', accessTokenExpiresAtUtc: isoIn(600_000) });
  handler = () => json({ ok: true });
  await httpClient.get('/api/things');
  assert.equal(calls[0].headers.Authorization, 'Bearer ACCESS-1');
});

// ── Refresh / logout ───────────────────────────────────────────────────────────

await check('refresh: POST without body, credentials include, X-Ninho-CSRF: 1, no Authorization, memory only', async () => {
  storeAuthTokenResponse({ accessToken: 'ACCESS-OLD', accessTokenExpiresAtUtc: isoIn(600_000) });
  handler = () =>
    json({ accessToken: 'ACCESS-NEW', accessTokenExpiresAtUtc: isoIn(900_000), refreshToken: 'RT-BODY' });
  await httpClient.refresh();
  const [call] = refreshCalls();
  assert.equal(call.method, 'POST');
  assert.equal(call.body, undefined);
  assert.equal(call.credentials, 'include');
  assert.equal(call.headers[CSRF_HEADER], '1');
  assert.equal(CSRF_HEADER, 'X-Ninho-CSRF');
  assert.equal(call.headers.Authorization, undefined);
  assert.equal(authSession.getAccessToken(), 'ACCESS-NEW');
  noTokenInStorage('ACCESS-OLD', 'ACCESS-NEW', 'RT-BODY');
});

await check('logout request: POST without body, CSRF header, credentials include', async () => {
  storeAuthTokenResponse({ accessToken: 'ACCESS-L', accessTokenExpiresAtUtc: isoIn(600_000) });
  handler = () => new Response(null, { status: 200 });
  await httpClient.post('/api/auth/logout', undefined, { skipRefresh: true, headers: httpClient.csrfHeaders() });
  assert.equal(calls[0].body, undefined);
  assert.equal(calls[0].headers['X-Ninho-CSRF'], '1');
  assert.equal(calls[0].credentials, 'include');
  clientState.resetClientState();
  assert.equal(authSession.getAccessToken(), null);
  noTokenInStorage('ACCESS-L');
});

await check('refresh singleton: 5 concurrent 401s → 1 refresh, each request retried once', async () => {
  storeAuthTokenResponse({ accessToken: 'EXPIRED', accessTokenExpiresAtUtc: isoIn(600_000) });
  const gate = deferred();
  handler = (c) => {
    if (c.url.endsWith('/api/auth/refresh')) return gate.promise;
    return c.headers.Authorization === 'Bearer FRESH' ? json({ ok: true }) : json({}, 401);
  };
  const all = Promise.all([1, 2, 3, 4, 5].map((i) => httpClient.get(`/api/r${i}`)));
  await new Promise((r) => setTimeout(r, 10));
  gate.resolve(json({ accessToken: 'FRESH', accessTokenExpiresAtUtc: isoIn(900_000) }));
  await all;
  assert.equal(refreshCalls().length, 1);
  assert.equal(calls.filter((c) => !c.url.endsWith('/api/auth/refresh')).length, 10);
  assert.equal(expiredEvents, 0);
});

await check('no 401 loop: failed refresh → one session-expired event for many requests, no retries', async () => {
  storeAuthTokenResponse({ accessToken: 'DEAD', accessTokenExpiresAtUtc: isoIn(600_000) });
  handler = (c) =>
    c.url.endsWith('/api/auth/refresh') ? json({ code: 'Auth_InvalidOrExpiredRefreshToken' }, 401) : json({}, 401);
  const results = await Promise.allSettled([1, 2, 3, 4].map((i) => httpClient.get(`/api/x${i}`)));
  assert.ok(results.every((r) => r.status === 'rejected'));
  assert.equal(refreshCalls().length, 1);
  assert.equal(calls.length, 5, '4 requests + 1 refresh, no retry after failed refresh');
  assert.equal(expiredEvents, 1);
  assert.equal(authSession.getAccessToken(), null);
  // Later 401s while already expired do not fire the event again.
  await httpClient.get('/api/later').catch(() => {});
  assert.equal(expiredEvents, 1);
});

await check('no 401 loop: retry still 401 after a good refresh → event once, no second refresh', async () => {
  storeAuthTokenResponse({ accessToken: 'A', accessTokenExpiresAtUtc: isoIn(600_000) });
  handler = (c) =>
    c.url.endsWith('/api/auth/refresh')
      ? json({ accessToken: 'B', accessTokenExpiresAtUtc: isoIn(900_000) })
      : json({}, 401);
  await httpClient.get('/api/y').catch(() => {});
  assert.equal(refreshCalls().length, 1);
  assert.equal(calls.length, 3);
  assert.equal(expiredEvents, 1);
});

await check('skipRefresh endpoints (login/logout) never trigger a refresh', async () => {
  handler = () => json({ code: 'User_InvalidCredentials' }, 401);
  await httpClient.post('/api/auth/login', { a: 1 }, { skipRefresh: true }).catch(() => {});
  assert.equal(refreshCalls().length, 0);
  assert.equal(expiredEvents, 0);
});

await check('refresh in flight when the session is reset does not resurrect the token', async () => {
  storeAuthTokenResponse({ accessToken: 'USER-A', accessTokenExpiresAtUtc: isoIn(600_000) });
  const gate = deferred();
  handler = () => gate.promise;
  const pending = httpClient.refresh().catch(() => 'rejected');
  await new Promise((r) => setTimeout(r, 5));
  clientState.resetClientState(); // logout / user switch
  gate.resolve(json({ accessToken: 'USER-A-REFRESHED', accessTokenExpiresAtUtc: isoIn(900_000) }));
  assert.equal(await pending, 'rejected');
  assert.equal(authSession.getAccessToken(), null);
});

await check('refresh is bound to the session epoch: after reset a new refresh is issued, old one discarded', async () => {
  const gates = [deferred(), deferred()];
  let n = 0;
  handler = (c) => (c.url.endsWith('/api/auth/refresh') ? gates[n++].promise : json({}));
  storeAuthTokenResponse({ accessToken: 'USER-A', accessTokenExpiresAtUtc: isoIn(600_000) });
  const first = httpClient.refresh().then(() => 'ok', () => 'rejected');
  await new Promise((r) => setTimeout(r, 5));
  clientState.resetClientState(); // logout de A
  const second = httpClient.refresh().then(() => 'ok', () => 'rejected');
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(refreshCalls().length, 2, 'the refresh of the old epoch must not be reused');
  gates[0].resolve(json({ accessToken: 'A-REFRESHED', accessTokenExpiresAtUtc: isoIn(900_000) }));
  gates[1].resolve(json({ accessToken: 'B-SESSION', accessTokenExpiresAtUtc: isoIn(900_000) }));
  assert.equal(await first, 'rejected');
  assert.equal(await second, 'ok');
  assert.equal(authSession.getAccessToken(), 'B-SESSION');
});

await check("A's request answered 401 after switch to B: no refresh, no retry with B's Bearer, no expiry", async () => {
  storeAuthTokenResponse({ accessToken: 'TOKEN-A', accessTokenExpiresAtUtc: isoIn(600_000) });
  const slow = deferred();
  handler = (c) => {
    if (c.url.endsWith('/api/slow')) return slow.promise;
    if (c.url.endsWith('/api/auth/refresh')) return json({ accessToken: 'X', accessTokenExpiresAtUtc: isoIn(900_000) });
    return json({ ok: true });
  };
  const pending = httpClient.get('/api/slow').then(() => 'ok', () => 'rejected');
  await new Promise((r) => setTimeout(r, 5));
  clientState.resetClientState({ keepPendingInvite: true }); // login de B
  storeAuthTokenResponse({ accessToken: 'TOKEN-B', accessTokenExpiresAtUtc: isoIn(600_000) });
  slow.resolve(json({}, 401));
  assert.equal(await pending, 'rejected');
  assert.equal(refreshCalls().length, 0);
  assert.equal(calls.filter((c) => c.headers.Authorization === 'Bearer TOKEN-B').length, 0);
  assert.equal(expiredEvents, 0);
  assert.equal(authSession.getAccessToken(), 'TOKEN-B');
});

await check("A's 401 → refresh in flight → switch to B: no retry with B's Bearer, no expiry of B", async () => {
  storeAuthTokenResponse({ accessToken: 'TOKEN-A', accessTokenExpiresAtUtc: isoIn(600_000) });
  const gate = deferred();
  handler = (c) => {
    if (c.url.endsWith('/api/auth/refresh')) return gate.promise;
    return json({}, 401);
  };
  const pending = httpClient.get('/api/data-of-a').then(() => 'ok', () => 'rejected');
  await new Promise((r) => setTimeout(r, 5));
  clientState.resetClientState({ keepPendingInvite: true });
  storeAuthTokenResponse({ accessToken: 'TOKEN-B', accessTokenExpiresAtUtc: isoIn(600_000) });
  gate.resolve(json({ accessToken: 'A-REFRESHED', accessTokenExpiresAtUtc: isoIn(900_000) }));
  assert.equal(await pending, 'rejected');
  assert.equal(calls.filter((c) => c.url.endsWith('/api/data-of-a')).length, 1, 'no retry');
  assert.equal(calls.filter((c) => c.headers.Authorization === 'Bearer TOKEN-B').length, 0);
  assert.equal(expiredEvents, 0);
  assert.equal(authSession.getAccessToken(), 'TOKEN-B');
});

await check("A's refresh fails after switch to B: B's session is not expired", async () => {
  storeAuthTokenResponse({ accessToken: 'TOKEN-A', accessTokenExpiresAtUtc: isoIn(600_000) });
  const gate = deferred();
  handler = (c) => (c.url.endsWith('/api/auth/refresh') ? gate.promise : json({}, 401));
  const pending = httpClient.get('/api/data-of-a').catch(() => 'rejected');
  await new Promise((r) => setTimeout(r, 5));
  clientState.resetClientState({ keepPendingInvite: true });
  storeAuthTokenResponse({ accessToken: 'TOKEN-B', accessTokenExpiresAtUtc: isoIn(600_000) });
  gate.resolve(json({}, 401));
  await pending;
  assert.equal(expiredEvents, 0);
  assert.equal(authSession.getAccessToken(), 'TOKEN-B');
});

await check("accessTokenFactory of A's connection never returns B's token", async () => {
  storeAuthTokenResponse({ accessToken: 'A-SHORT', accessTokenExpiresAtUtc: isoIn(10_000) });
  const gate = deferred();
  handler = () => gate.promise;
  const pending = getFreshAccessToken();
  await new Promise((r) => setTimeout(r, 5));
  clientState.resetClientState({ keepPendingInvite: true });
  storeAuthTokenResponse({ accessToken: 'TOKEN-B', accessTokenExpiresAtUtc: isoIn(600_000) });
  gate.resolve(json({ accessToken: 'A-RENEWED', accessTokenExpiresAtUtc: isoIn(900_000) }));
  assert.equal(await pending, '');
  assert.equal(expiredEvents, 0);
  assert.equal(authSession.getAccessToken(), 'TOKEN-B');
});

// ── SignalR accessTokenFactory ─────────────────────────────────────────────────

await check('accessTokenFactory renews when token expires in < 60 s, not when it has time left', async () => {
  handler = () => json({ accessToken: 'RENEWED', accessTokenExpiresAtUtc: isoIn(900_000) });
  storeAuthTokenResponse({ accessToken: 'LONG', accessTokenExpiresAtUtc: isoIn(10 * 60_000) });
  assert.equal(await getFreshAccessToken(), 'LONG');
  assert.equal(refreshCalls().length, 0);
  storeAuthTokenResponse({ accessToken: 'SHORT', accessTokenExpiresAtUtc: isoIn(30_000) });
  assert.equal(await getFreshAccessToken(), 'RENEWED');
  assert.equal(refreshCalls().length, 1);
});

await check('accessTokenFactory refreshes when there is no token; reconnect uses the new token', async () => {
  let n = 0;
  handler = () => json({ accessToken: `T${++n}`, accessTokenExpiresAtUtc: isoIn(n === 1 ? 20_000 : 900_000) });
  assert.equal(await getFreshAccessToken(), 'T1'); // connect
  assert.equal(await getFreshAccessToken(), 'T2'); // reconnect: T1 is about to expire
  assert.equal(await getFreshAccessToken(), 'T2'); // reconnect again: still valid
  assert.equal(refreshCalls().length, 2);
});

await check('accessTokenFactory: failed refresh → empty token and session expired once', async () => {
  handler = () => json({}, 401);
  storeAuthTokenResponse({ accessToken: 'S', accessTokenExpiresAtUtc: isoIn(1_000) });
  assert.equal(await getFreshAccessToken(), '');
  assert.equal(await getFreshAccessToken(), '');
  assert.equal(expiredEvents, 1);
});

// ── resetClientState ───────────────────────────────────────────────────────────

await check('resetClientState clears token, module caches, hubs, personal storage, pending invite', () => {
  const cache = new Map([['nest-a:expense', ['cat']]]);
  clientState.registerClientStateReset('testCache', () => cache.clear());
  let stops = 0;
  hubs.trackHubConnection({ stop: async () => void stops++ });
  hubs.trackHubConnection({ stop: async () => void stops++ });
  storeAuthTokenResponse({ accessToken: 'TOK', accessTokenExpiresAtUtc: isoIn(600_000) });
  localStore.setItem('ninho-weather-preferences', '{"manualCity":"Goiânia","coords":{"latitude":1,"longitude":2}}');
  localStore.setItem('ninho-theme', 'dark');
  localStore.setItem('ninho_refresh_token', 'LEGACY');
  localStore.setItem('ninho-notification-preferences', '{"info":false}');
  localStore.setItem(clientState.MARKET_ONBOARDING_STORAGE_KEY, 'true');
  localStore.setItem('ninho_onboarding_user-a', '{"hasCompletedInitial":true}');
  localStore.setItem('ninho_onboarding_user-b', '{"hasCompletedInitial":false}');
  localStore.setItem('ninho_language', 'en-US');
  pendingInvite.setPendingInviteToken('INVITE-TOKEN');

  clientState.resetClientState();

  assert.equal(authSession.getAccessToken(), null);
  assert.equal(cache.size, 0);
  assert.equal(stops, 2);
  assert.equal(hubs.trackedHubConnectionCount(), 0);
  assert.equal(localStore.getItem('ninho-weather-preferences'), null);
  assert.equal(localStore.getItem('ninho_refresh_token'), null);
  assert.equal(localStore.getItem('ninho-theme'), 'dark');
  assert.equal(localStore.getItem('ninho_language'), 'en-US');
  assert.equal(localStore.getItem('ninho-notification-preferences'), null);
  assert.equal(localStore.getItem(clientState.MARKET_ONBOARDING_STORAGE_KEY), null);
  assert.equal(localStore.getItem('ninho_onboarding_user-a'), null);
  assert.equal(localStore.getItem('ninho_onboarding_user-b'), null);
  assert.equal(pendingInvite.getPendingInviteToken(), null);
});

await check('resetClientState({ keepPendingInvite }) keeps the invite (login/Google callback)', () => {
  pendingInvite.setPendingInviteToken('INVITE-KEEP');
  pendingInvite.setPendingInviteCode('ABC123');
  clientState.resetClientState({ keepPendingInvite: true });
  assert.equal(pendingInvite.getPendingInviteToken(), 'INVITE-KEEP');
  assert.equal(pendingInvite.getPendingInviteCode(), 'ABC123');
  clientState.resetClientState();
  assert.equal(pendingInvite.getPendingInviteToken(), null);
});

await check('category cache is registered for reset (useCategories)', () => {
  const src = read('src/hooks/useCategories.ts');
  assert.match(src, /registerClientStateReset\('categoryCache', clearCategoryCache\)/);
  assert.match(read('src/contexts/AppContext.tsx'), /import '@\/hooks\/useCategories';/);
});

await check('user isolation: A → logout → B carries nothing of A', async () => {
  const userCache = new Map<string, string>();
  clientState.registerClientStateReset('isolationCache', () => userCache.clear());
  let hubStopped = false;

  // User A
  storeAuthTokenResponse({ accessToken: 'TOKEN-A', accessTokenExpiresAtUtc: isoIn(600_000) });
  userCache.set('nest-A', 'finances of A');
  hubs.trackHubConnection({ stop: async () => void (hubStopped = true) });
  localStore.setItem('ninho-weather-preferences', '{"manualCity":"Cidade-A"}');
  pendingInvite.setPendingInviteToken('INVITE-FOR-A');

  // Logout (what authService.logout/AppContext.clearUser do)
  clientState.resetClientState();

  // User B logs in (authService.login: reset keeping invite, then store)
  clientState.resetClientState({ keepPendingInvite: true });
  storeAuthTokenResponse({ accessToken: 'TOKEN-B', accessTokenExpiresAtUtc: isoIn(600_000) });
  handler = () => json({});
  await httpClient.get('/api/me');

  assert.equal(calls.at(-1)?.headers.Authorization, 'Bearer TOKEN-B');
  assert.equal(userCache.size, 0);
  assert.ok(hubStopped);
  assert.equal(localStore.getItem('ninho-weather-preferences'), null);
  assert.equal(pendingInvite.getPendingInviteToken(), null, "A's invite must not reach B");
  assert.ok(!calls.some((c) => JSON.stringify(c).includes('TOKEN-A')), "a request after logout carried A's token");
  noTokenInStorage('TOKEN-A', 'TOKEN-B');
});

// ── returnUrl ──────────────────────────────────────────────────────────────────

await check('returnUrl: only local paths (normalized, case-insensitive blocklist)', () => {
  const ok: Array<[string, string]> = [
    ['/dashboard', '/dashboard'],
    ['/financial?month=2026-12#top', '/financial?month=2026-12#top'],
    ['/invite', '/invite'],
    ['/a?x=..//y', '/a?x=..//y'],
  ];
  for (const [input, expected] of ok) assert.equal(toSafeLocalPath(input), expected, input);
  const bad = [
    '//evil.example',
    '\\\\evil.example',
    '\\evil.example',
    '/\\evil.example',
    'https://evil.example',
    'http:/evil.example',
    'javascript:alert(1)',
    '/%2F%2Fevil.example',
    '/%2f%2fevil.example',
    '%2F%2Fevil.example',
    '/%5Cevil.example',
    '/%252F%252Fevil.example',
    '/\t/evil.example',
    '/%09/evil.example',
    ' //evil.example',
    'dashboard',
    '',
    // dot segments that normalize to //evil.example
    '/a/..//evil.example',
    '/..//evil.example',
    '/a/%2e%2e//evil.example',
    '/a/%2E%2E//evil.example',
    '/a/b%2f..%2f..%2f%2fevil.example',
    '/a/./b',
    // blocked routes, any case
    '/auth/google/callback?returnUrl=//x',
    '/AUTH/GOOGLE/CALLBACK',
    '/login',
    '/Login',
    '/LOGIN/x',
    '/Register',
  ];
  for (const input of bad) assert.equal(toSafeLocalPath(input), '/dashboard', JSON.stringify(input));
  assert.equal(toSafeLocalPath(null), '/dashboard');
  assert.equal(toSafeLocalPath('//x', '/home'), '/home');
  for (const input of ['/a/..//evil.example', '/..//evil.example']) {
    assert.ok(!new URL(toSafeLocalPath(input), 'https://app.test').href.includes('evil'), input);
  }
});

await check('buildGoogleLoginUrl always carries a validated local returnUrl', () => {
  const url = new URL(authService.buildGoogleLoginUrl('/a/..//evil.example'), 'https://app.test');
  assert.equal(url.pathname, '/api/auth/google');
  assert.equal(url.searchParams.get('returnUrl'), '/dashboard');
  const ok = new URL(authService.buildGoogleLoginUrl('/financial'), 'https://app.test');
  assert.equal(ok.searchParams.get('returnUrl'), '/financial');
});

// ── Tokens fora da URL ─────────────────────────────────────────────────────────

await check('reset/verify token: read, then removed from the address bar with replaceState', () => {
  win.setUrl('https://app.test/recovery-password?token=SECRET-RESET&lang=pt#f');
  const before = win.history.replaceCalls;
  const routerState = win.history.state;
  assert.equal(readQueryParam('token'), 'SECRET-RESET');
  stripQueryParams(['token']);
  assert.equal(win.history.replaceCalls, before + 1);
  assert.ok(!win.location.href.includes('SECRET-RESET'));
  assert.equal(win.location.search, '?lang=pt');
  assert.equal(win.location.hash, '#f');
  assert.equal(win.history.state, routerState, 'React Router history.state is preserved');
  stripQueryParams(['token']);
  assert.equal(win.history.replaceCalls, before + 1, 'no-op when nothing to remove');
});

await check('bootstrap capture (main.tsx): tokens leave the URL before React; kept in memory/sessionStorage', () => {
  const setInvite = pendingInvite.setPendingInviteToken;
  const clearInvite = pendingInvite.clearPendingInviteToken;
  for (const route of ['/recovery-password', '/reset-password', '/verify-email', '/Verify-Email/']) {
    win.setUrl(`https://app.test${route}?token=SECRET-${route.length}&x=1`);
    urlSecrets.captureUrlSecrets(setInvite, clearInvite);
    assert.ok(!win.location.href.includes('SECRET'), route);
    assert.equal(win.location.search, '?x=1');
    assert.equal(urlSecrets.getCapturedUrlToken(), `SECRET-${route.length}`, route);
    noTokenInStorage(`SECRET-${route.length}`);
  }
  win.setUrl('https://app.test/invite?token=INVITE-SECRET');
  urlSecrets.captureUrlSecrets(setInvite, clearInvite);
  assert.equal(win.location.href, 'https://app.test/invite');
  assert.equal(pendingInvite.getPendingInviteToken(), 'INVITE-SECRET');
  win.setUrl('https://app.test/invite?code=ABC123&token=DROP-ME');
  urlSecrets.captureUrlSecrets(setInvite, clearInvite);
  assert.equal(win.location.href, 'https://app.test/invite?code=ABC123');
  assert.equal(pendingInvite.getPendingInviteToken(), null);
  win.setUrl('https://app.test/login?inviteToken=LEGACY-INV');
  urlSecrets.captureUrlSecrets(setInvite, clearInvite);
  assert.equal(win.location.href, 'https://app.test/login');
  assert.equal(pendingInvite.getPendingInviteToken(), 'LEGACY-INV');
  // Unrelated routes keep their query untouched.
  win.setUrl('https://app.test/financial?token=not-a-secret-route');
  urlSecrets.captureUrlSecrets(setInvite, clearInvite);
  assert.equal(win.location.search, '?token=not-a-secret-route');
  const main = read('src/main.tsx');
  const captureAt = main.indexOf('captureUrlSecrets(setPendingInviteToken, clearPendingInviteToken);');
  assert.ok(captureAt > 0 && captureAt < main.indexOf('ReactDOM.createRoot'), 'capture runs before React mounts');
});

// ── authService (modo API, fetch simulado) ─────────────────────────────────────

await check('authService.login: memory only, resets previous state, keeps pending invite', async () => {
  storeAuthTokenResponse({ accessToken: 'PREVIOUS', accessTokenExpiresAtUtc: isoIn(600_000) });
  const cache = new Map([['k', 'v']]);
  clientState.registerClientStateReset('loginCache', () => cache.clear());
  pendingInvite.setPendingInviteToken('INV');
  handler = () => json({ accessToken: 'LOGGED', accessTokenExpiresAtUtc: isoIn(900_000), refreshToken: 'RT' });
  await authService.login({ usernameOrEmail: 'a@b.co', password: 'x' });
  assert.equal(authSession.getAccessToken(), 'LOGGED');
  assert.equal(cache.size, 0);
  assert.equal(pendingInvite.getPendingInviteToken(), 'INV');
  noTokenInStorage('LOGGED', 'RT', 'PREVIOUS');
});

await check('authService.logout: token cleared BEFORE the POST; no body; CSRF; reset after', async () => {
  storeAuthTokenResponse({ accessToken: 'LIVE', accessTokenExpiresAtUtc: isoIn(600_000) });
  pendingInvite.setPendingInviteToken('INV');
  let tokenDuringPost: string | null = 'unset';
  handler = (c) => {
    if (c.url.endsWith('/api/auth/logout')) tokenDuringPost = authSession.getAccessToken();
    return new Response(null, { status: 200 });
  };
  await authService.logout();
  const post = calls.find((c) => c.url.endsWith('/api/auth/logout'));
  assert.ok(post);
  assert.equal(tokenDuringPost, null, 'memory token must be gone before the POST');
  assert.equal(post.headers.Authorization, undefined);
  assert.equal(post.body, undefined);
  assert.equal(post.method, 'POST');
  assert.equal(post.headers['X-Ninho-CSRF'], '1');
  assert.equal(post.credentials, 'include');
  assert.equal(pendingInvite.getPendingInviteToken(), null);
});

await check('authService.logout: network/server failure is absorbed, state still reset', async () => {
  storeAuthTokenResponse({ accessToken: 'LIVE', accessTokenExpiresAtUtc: isoIn(600_000) });
  let stopped = false;
  hubs.trackHubConnection({ stop: async () => void (stopped = true) });
  handler = () => {
    throw new TypeError('Failed to fetch');
  };
  await authService.logout(); // must not reject (sidebar/mobile nav then clear and navigate)
  assert.equal(authSession.getAccessToken(), null);
  assert.ok(stopped);
  handler = () => json({ code: 'Auth_CsrfValidationFailed' }, 403);
  await authService.logout();
});

await check('authService.logout racing a refresh: the refresh cannot bring the token back', async () => {
  storeAuthTokenResponse({ accessToken: 'LIVE', accessTokenExpiresAtUtc: isoIn(600_000) });
  const gate = deferred();
  handler = (c) => (c.url.endsWith('/api/auth/refresh') ? gate.promise : new Response(null, { status: 200 }));
  const refreshing = httpClient.refresh().catch(() => 'rejected');
  await new Promise((r) => setTimeout(r, 5));
  await authService.logout();
  gate.resolve(json({ accessToken: 'RESURRECTED', accessTokenExpiresAtUtc: isoIn(900_000) }));
  await refreshing;
  assert.equal(authSession.getAccessToken(), null);
});

await check('authService.resetPassword: JSON body { token, newPassword }, no query string', async () => {
  handler = () => json({});
  await authService.resetPassword({ token: 'RST-TOKEN', newPassword: 'long enough pass' });
  const [call] = calls;
  assert.equal(call.method, 'POST');
  assert.equal(new URL(call.url, 'https://app.test').search, '');
  assert.ok(!call.url.includes('RST-TOKEN'));
  assert.deepEqual(JSON.parse(String(call.body)), { token: 'RST-TOKEN', newPassword: 'long enough pass' });
});

await check('authService.verifyEmail posts { token } once in the body', async () => {
  handler = () => json({});
  await authService.verifyEmail('VERIFY-TOKEN');
  assert.equal(calls.length, 1);
  assert.ok(calls[0].url.endsWith('/api/auth/email/verify'));
  assert.deepEqual(JSON.parse(String(calls[0].body)), { token: 'VERIFY-TOKEN' });
});

await check('authService.completeGoogleLogin: waits for the page-load refresh, then refreshes for the new session', async () => {
  let n = 0;
  const first = deferred();
  handler = () => (++n === 1 ? first.promise : json({ accessToken: 'GOOGLE-SESSION', accessTokenExpiresAtUtc: isoIn(900_000) }));
  const boot = httpClient.refresh().catch(() => {}); // AppContext.checkSession on page load
  await new Promise((r) => setTimeout(r, 5));
  const done = authService.completeGoogleLogin();
  first.resolve(json({ accessToken: 'BOOT', accessTokenExpiresAtUtc: isoIn(900_000) }));
  await boot;
  await done;
  assert.equal(authSession.getAccessToken(), 'GOOGLE-SESSION');
});

await check('resend verification: 429 shows the rate-limit message, others the fallback', () => {
  const rate = authService.resendVerificationErrorMessage({ status: 429 }, 'FALLBACK');
  assert.notEqual(rate, 'FALLBACK');
  assert.match(rate, /tentativas|attempts|intentos/i);
  assert.equal(authService.resendVerificationErrorMessage({ status: 500 }, 'FALLBACK'), 'FALLBACK');
  assert.equal(authService.resendVerificationErrorMessage(new Error('x'), 'FALLBACK'), 'FALLBACK');
});

await check('error dictionary lookups ignore prototype keys (?authError=__proto__ etc.)', () => {
  for (const code of ['__proto__', 'toString', 'constructor', 'hasOwnProperty', 'valueOf', '__defineGetter__']) {
    for (const lang of ['pt-BR', 'en-US', 'es-ES'] as const) {
      const msg = getErrorMessageByCode(code, lang);
      assert.equal(msg, undefined, `${code} (${lang}) returned ${typeof msg}`);
    }
  }
  assert.equal(typeof getErrorMessageByCode('User_Google_SubjectMismatch', 'es-ES'), 'string');
});

await check('no token persistence anywhere in auth code; no VITE_GOOGLE_*', () => {
  for (const file of [
    'src/services/api/httpClient.ts',
    'src/services/api/authSession.ts',
    'src/services/authService.ts',
    'src/services/clientState.ts',
  ]) {
    const src = read(file);
    assert.ok(!/(localStorage|sessionStorage)\.setItem/.test(src), `${file} writes to storage`);
    assert.ok(!/tokenStorage/.test(src), `${file} still uses tokenStorage`);
  }
  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
      d.isDirectory() ? walk(path.join(dir, d.name)) : [path.join(dir, d.name)]
    );
  const offenders = walk(path.join(rootDir, 'src')).filter((f) => /\.(ts|tsx)$/.test(f) && fs.readFileSync(f, 'utf8').includes('VITE_GOOGLE'));
  assert.deepEqual(offenders, []);
});

// ── SignalR real HubConnection (LongPolling sobre fetch simulado) ─────────────

const RS = '\x1e';

class FetchSignalRHttpClient extends signalR.HttpClient {
  async send(request: signalR.HttpRequest): Promise<signalR.HttpResponse> {
    if (request.abortSignal?.aborted) {
      throw new signalR.AbortError();
    }
    const controller = new AbortController();
    let rejectAbort: ((err: unknown) => void) | null = null;
    const abortPromise = new Promise<never>((_, reject) => {
      rejectAbort = reject;
    });
    if (request.abortSignal) {
      request.abortSignal.onabort = () => {
        controller.abort();
        rejectAbort?.(new signalR.AbortError());
      };
    }
    try {
      const response = await Promise.race([
        fetch(request.url!, {
          method: request.method ?? 'GET',
          headers: request.headers ?? {},
          body: request.content as BodyInit | undefined,
          signal: controller.signal,
        }),
        abortPromise,
      ]);
      const text = await response.text();
      if (!response.ok) {
        throw new signalR.HttpError(text || response.statusText, response.status);
      }
      return new signalR.HttpResponse(response.status, response.statusText, text);
    } catch (err) {
      if (controller.signal.aborted) throw new signalR.AbortError();
      throw err;
    }
  }
}

/**
 * Servidor SignalR LongPolling mínimo para exercitar `signalR.HubConnection` real (negociação,
 * handshake JSON, `withAutomaticReconnect`, `HubConnectionState` e frames `CloseMessage`).
 */
function createFakeLongPollHubServer(opts?: { acceptedToken?: () => string | null }) {
  let connSeq = 0;
  const activePolls = new Map<string, { resolve: (r: Response) => void }>();
  const queuedFrames = new Map<string, string[]>();
  const negotiatedTokens: string[] = [];
  const connectedIds = new Set<string>();

  function enqueueFrame(connId: string, frame: string) {
    const waiter = activePolls.get(connId);
    if (waiter) {
      activePolls.delete(connId);
      waiter.resolve(new Response(frame, { status: 200 }));
    } else {
      const q = queuedFrames.get(connId) ?? [];
      q.push(frame);
      queuedFrames.set(connId, q);
    }
  }

  function sendCloseToAll(error: string | undefined, allowReconnect: boolean) {
    const frame = `${JSON.stringify({ type: 7, ...(error ? { error } : {}), allowReconnect })}${RS}`;
    for (const connId of [...new Set([...activePolls.keys(), ...connectedIds])]) {
      enqueueFrame(connId, frame);
    }
  }

  function abortAllPolls() {
    for (const [connId, waiter] of activePolls.entries()) {
      activePolls.delete(connId);
      waiter.resolve(new Response(null, { status: 204 }));
    }
  }

  function handleCall(c: Call): Promise<Response> | Response | null {
    const u = new URL(c.url, 'https://app.test');
    if (!u.pathname.startsWith('/hubs/')) return null;

    if (u.pathname.endsWith('/negotiate')) {
      const auth = c.headers.Authorization ?? c.headers.authorization ?? '';
      const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
      negotiatedTokens.push(token);
      const expected = opts?.acceptedToken?.();
      if (!token || (expected && token !== expected)) {
        return new Response('Unauthorized', { status: 401, statusText: 'Unauthorized' });
      }
      const id = `conn-${++connSeq}`;
      return json({
        connectionId: id,
        connectionToken: id,
        negotiateVersion: 1,
        availableTransports: [{ transport: 'LongPolling', transferFormats: ['Text'] }],
      });
    }

    const id = u.searchParams.get('id') ?? 'conn-0';
    if (c.method === 'DELETE') {
      connectedIds.delete(id);
      const waiter = activePolls.get(id);
      if (waiter) {
        activePolls.delete(id);
        waiter.resolve(new Response(null, { status: 204 }));
      }
      return new Response(null, { status: 202 });
    }
    if (c.method === 'POST') {
      const bodyStr = typeof c.body === 'string' ? c.body : '';
      // Client sent SignalR JSON handshake → enqueue empty handshake ack `{}\x1e`
      if (bodyStr.includes('"protocol"')) {
        enqueueFrame(id, `{}${RS}`);
      }
      return new Response('', { status: 200 });
    }
    if (c.method === 'GET') {
      // First GET in SignalR LongPollingTransport is the connect probe (must return empty 200).
      if (!connectedIds.has(id)) {
        connectedIds.add(id);
        return new Response('', { status: 200 });
      }
      const q = queuedFrames.get(id);
      if (q && q.length > 0) {
        return new Response(q.shift()!, { status: 200 });
      }
      return new Promise<Response>((resolve) => {
        activePolls.set(id, { resolve });
      });
    }
    return new Response('', { status: 404 });
  }

  function buildConnection(url: string, lifecycle: hubs.HubLifecycleController): signalR.HubConnection {
    return new signalR.HubConnectionBuilder()
      .withUrl(url, {
        accessTokenFactory: lifecycle.accessTokenFactory,
        httpClient: new FetchSignalRHttpClient(),
        transport: signalR.HttpTransportType.LongPolling,
      })
      .withAutomaticReconnect(lifecycle.reconnectPolicy)
      .configureLogging(signalR.LogLevel.None)
      .build();
  }

  return { handleCall, buildConnection, sendCloseToAll, abortAllPolls, negotiatedTokens };
}

async function waitUntil(predicate: () => boolean, timeoutMs = 1000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  assert.fail(`waitUntil timed out after ${timeoutMs}ms`);
}

await check('SignalR hooks (AST): every HubConnectionBuilder in src/ wires createHubLifecycle', () => {
  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
      d.isDirectory() ? walk(path.join(dir, d.name)) : [path.join(dir, d.name)]
    );
  const builderFiles: string[] = [];
  for (const fullPath of walk(path.join(rootDir, 'src'))) {
    if (!/\.(ts|tsx)$/.test(fullPath) || /\.stories\.(ts|tsx)$/.test(fullPath)) continue;
    const text = fs.readFileSync(fullPath, 'utf8');
    const sf = ts.createSourceFile(fullPath, text, ts.ScriptTarget.Latest, true);
    let hasBuilder = false;
    let hasCreateLifecycle = false;
    let hasAttachAndStart = false;
    let hasStop = false;
    let hasWithReconnectPolicy = false;
    let hasAccessTokenFactory = false;

    const visit = (node: ts.Node) => {
      if (ts.isNewExpression(node) && node.expression.getText(sf).endsWith('HubConnectionBuilder')) {
        hasBuilder = true;
      }
      if (ts.isCallExpression(node)) {
        const callee = node.expression.getText(sf);
        if (callee === 'createHubLifecycle') hasCreateLifecycle = true;
        if (callee.endsWith('.attachAndStart')) hasAttachAndStart = true;
        if (callee.endsWith('.stop')) hasStop = true;
        if (callee.endsWith('.withAutomaticReconnect') && node.arguments.length === 1) {
          if (node.arguments[0].getText(sf).endsWith('.reconnectPolicy')) {
            hasWithReconnectPolicy = true;
          }
        }
      }
      if (
        ts.isPropertyAssignment(node) &&
        node.name.getText(sf) === 'accessTokenFactory' &&
        node.initializer.getText(sf).endsWith('.accessTokenFactory')
      ) {
        hasAccessTokenFactory = true;
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);

    if (hasBuilder) {
      const rel = path.relative(rootDir, fullPath).replace(/\\/g, '/');
      builderFiles.push(rel);
      assert.ok(hasCreateLifecycle, `${rel}: must call createHubLifecycle()`);
      assert.ok(hasAccessTokenFactory, `${rel}: must pass lifecycle.accessTokenFactory`);
      assert.ok(hasWithReconnectPolicy, `${rel}: must pass lifecycle.reconnectPolicy`);
      assert.ok(hasAttachAndStart, `${rel}: must call lifecycle.attachAndStart()`);
      assert.ok(hasStop, `${rel}: must call lifecycle.stop() in cleanup`);
    }
  }
  assert.deepEqual(builderFiles.sort(), [
    'src/hooks/useNotificationRealtime.ts',
    'src/hooks/useSignalR.ts',
  ]);
});

await check('transient refresh failures (503, thrown fetch, 429) NEVER expire session and keep token', async () => {
  const tokenA = makeJwt({ sub: 'user-A', exp: Math.floor(Date.now() / 1000) + 600 });
  storeAuthTokenResponse({ accessToken: tokenA, accessTokenExpiresAtUtc: isoIn(10 * 60_000) });

  // 1) 503 Service Unavailable
  handler = () => json({ message: 'unavailable' }, 503);
  assert.equal(await getFreshAccessToken({ rejectToken: tokenA }), '');
  assert.equal(expiredEvents, 0, '503 must NOT fire auth:session-expired');
  assert.equal(authSession.getAccessToken(), tokenA, '503 must preserve in-memory token');

  // 2) Thrown fetch (network offline / timeout)
  handler = () => {
    throw new TypeError('Failed to fetch');
  };
  assert.equal(await getFreshAccessToken({ rejectToken: tokenA }), '');
  assert.equal(expiredEvents, 0, 'thrown fetch must NOT fire auth:session-expired');
  assert.equal(authSession.getAccessToken(), tokenA, 'thrown fetch must preserve in-memory token');

  // 3) 429 Too Many Requests
  handler = () => json({ message: 'slow down' }, 429);
  assert.equal(await getFreshAccessToken({ rejectToken: tokenA }), '');
  assert.equal(expiredEvents, 0, '429 must NOT fire auth:session-expired');
  assert.equal(authSession.getAccessToken(), tokenA, '429 must preserve in-memory token');

  // 4) Normal HTTP 401 -> refresh returns 503 must NOT expire session either
  handler = (c) => (c.url.endsWith('/api/auth/refresh') ? json({}, 503) : json({}, 401));
  await assert.rejects(() => httpClient.get('/api/items'));
  assert.equal(expiredEvents, 0, 'HTTP 401 with 503 refresh must NOT expire session');
  assert.equal(authSession.getAccessToken(), tokenA);

  // 5) Later recovery (200) succeeds with same user subject
  const tokenA2 = makeJwt({ sub: 'user-A', exp: Math.floor(Date.now() / 1000) + 900 });
  handler = () => json({ accessToken: tokenA2, accessTokenExpiresAtUtc: isoIn(15 * 60_000) });
  assert.equal(await getFreshAccessToken({ rejectToken: tokenA }), tokenA2);
  assert.equal(authSession.getAccessToken(), tokenA2);
  assert.equal(expiredEvents, 0);
});

await check('authoritative 401 and 403 from refresh expire session once', async () => {
  for (const status of [401, 403]) {
    freshState();
    const tokenA = makeJwt({ sub: 'user-A', exp: Math.floor(Date.now() / 1000) + 10 });
    storeAuthTokenResponse({ accessToken: tokenA, accessTokenExpiresAtUtc: isoIn(10_000) });
    handler = () => json({ code: 'Auth_InvalidOrExpiredRefreshToken' }, status);
    assert.equal(await getFreshAccessToken(), '');
    assert.equal(await getFreshAccessToken(), '');
    assert.equal(expiredEvents, 1, `status ${status} must expire session exactly once`);
    assert.equal(authSession.getAccessToken(), null, `status ${status} must clear in-memory token`);
  }
});

await check('real HubConnection: CloseOnAuthenticationExpiration with 503 → throw → 429 → 200 recovers without expiring session', async () => {
  const tokenA1 = makeJwt({ sub: 'user-A', exp: Math.floor(Date.now() / 1000) + 600 });
  const tokenA2 = makeJwt({ sub: 'user-A', exp: Math.floor(Date.now() / 1000) + 900 });
  let validToken = tokenA1;
  let refreshAttempt = 0;

  const hubServer = createFakeLongPollHubServer({ acceptedToken: () => validToken });
  handler = (c) => {
    const hubRes = hubServer.handleCall(c);
    if (hubRes) return hubRes;
    if (c.url.endsWith('/api/auth/refresh')) {
      refreshAttempt++;
      if (refreshAttempt === 1) return json({}, 503);
      if (refreshAttempt === 2) throw new TypeError('Network unreachable');
      if (refreshAttempt === 3) return json({}, 429);
      validToken = tokenA2;
      return json({ accessToken: tokenA2, accessTokenExpiresAtUtc: isoIn(15 * 60_000) });
    }
    return json({}, 404);
  };

  storeAuthTokenResponse({ accessToken: tokenA1, accessTokenExpiresAtUtc: isoIn(10 * 60_000) });
  const connectedHistory: boolean[] = [];
  const lifecycle = hubs.createHubLifecycle({
    onConnectedChange: (v) => connectedHistory.push(v),
    closeRecoveryDelaysMs: [10, 10, 10, 10],
  });
  const connection = hubServer.buildConnection('https://app.test/hubs/dashboard?nestId=n1', lifecycle);
  lifecycle.attachAndStart(connection);

  await waitUntil(() => connection.state === signalR.HubConnectionState.Connected);
  assert.equal(hubServer.negotiatedTokens.at(-1), tokenA1);

  // Server closes with CloseOnAuthenticationExpiration (`allowReconnect: false`)
  validToken = tokenA2; // old token rejected on server
  hubServer.sendCloseToAll('Connection closed because authentication expired.', false);

  await waitUntil(
    () =>
      refreshAttempt === 4 &&
      connection.state === signalR.HubConnectionState.Connected &&
      hubServer.negotiatedTokens.at(-1) === tokenA2
  );

  assert.equal(expiredEvents, 0, 'transient 503/throw/429 must NEVER fire session-expired');
  assert.equal(refreshCalls().length, 4, 'bounded retries: 1 refresh per backoff step, no storm');
  assert.equal(authSession.getAccessToken(), tokenA2);
  assert.equal(connectedHistory.at(-1), true);

  await lifecycle.stop();
  hubServer.abortAllPolls();
  assert.equal(connection.state, signalR.HubConnectionState.Disconnected);
});

await check('real HubConnection: transient network blip (allowReconnect: true, valid token) reconnects with ZERO refreshes', async () => {
  const tokenA1 = makeJwt({ sub: 'user-A', exp: Math.floor(Date.now() / 1000) + 600 });
  const hubServer = createFakeLongPollHubServer({ acceptedToken: () => tokenA1 });
  handler = (c) => {
    const hubRes = hubServer.handleCall(c);
    if (hubRes) return hubRes;
    if (c.url.endsWith('/api/auth/refresh')) return json({}, 503); // even if refresh would 503!
    return json({}, 404);
  };

  storeAuthTokenResponse({ accessToken: tokenA1, accessTokenExpiresAtUtc: isoIn(10 * 60_000) });
  const lifecycle = hubs.createHubLifecycle({
    onConnectedChange: () => {},
    reconnectDelaysMs: [5, 10],
  });
  const connection = hubServer.buildConnection('https://app.test/hubs/notifications', lifecycle);
  let sawReconnecting = false;
  let sawReconnected = false;
  connection.onreconnecting(() => (sawReconnecting = true));
  connection.onreconnected(() => (sawReconnected = true));

  lifecycle.attachAndStart(connection);
  await waitUntil(() => connection.state === signalR.HubConnectionState.Connected);

  // Transient server close with allowReconnect: true (not auth expiry)
  hubServer.sendCloseToAll('transient transport blip', true);

  await waitUntil(() => sawReconnected && connection.state === signalR.HubConnectionState.Connected);
  assert.ok(sawReconnecting, 'must enter real Reconnecting state');
  assert.equal(refreshCalls().length, 0, 'must NOT force refresh when token still has > 60 s left');
  assert.equal(expiredEvents, 0);
  assert.deepEqual(hubServer.negotiatedTokens, [tokenA1, tokenA1]);

  await lifecycle.stop();
  hubServer.abortAllPolls();
});

await check('real HubConnection: 3 hubs on CloseOnAuthenticationExpiration share 1 refresh and all reconnect', async () => {
  const tokenA1 = makeJwt({ sub: 'user-A', exp: Math.floor(Date.now() / 1000) + 600 });
  const tokenA2 = makeJwt({ sub: 'user-A', exp: Math.floor(Date.now() / 1000) + 900 });
  let validToken = tokenA1;

  const hubServer = createFakeLongPollHubServer({ acceptedToken: () => validToken });
  handler = (c) => {
    const hubRes = hubServer.handleCall(c);
    if (hubRes) return hubRes;
    if (c.url.endsWith('/api/auth/refresh')) {
      validToken = tokenA2;
      return json({ accessToken: tokenA2, accessTokenExpiresAtUtc: isoIn(15 * 60_000) });
    }
    return json({}, 404);
  };

  storeAuthTokenResponse({ accessToken: tokenA1, accessTokenExpiresAtUtc: isoIn(10 * 60_000) });
  const items = ['/hubs/dashboard?nestId=n1', '/hubs/shopping-list?nestId=n1', '/hubs/notifications'].map(
    (u) => {
      const lifecycle = hubs.createHubLifecycle({
        onConnectedChange: () => {},
        closeRecoveryDelaysMs: [10, 20],
      });
      const connection = hubServer.buildConnection(`https://app.test${u}`, lifecycle);
      lifecycle.attachAndStart(connection);
      return { lifecycle, connection };
    }
  );

  await waitUntil(() => items.every((x) => x.connection.state === signalR.HubConnectionState.Connected));
  assert.equal(hubs.trackedHubConnectionCount(), 3);

  validToken = tokenA2;
  hubServer.sendCloseToAll('Connection closed because authentication expired.', false);

  await waitUntil(
    () =>
      items.every((x) => x.connection.state === signalR.HubConnectionState.Connected) &&
      hubServer.negotiatedTokens.filter((t) => t === tokenA2).length === 3
  );
  assert.equal(refreshCalls().length, 1, 'all 3 real hubs must share a single refresh call');
  assert.equal(expiredEvents, 0);

  await Promise.all(items.map((x) => x.lifecycle.stop()));
  hubServer.abortAllPolls();
});

await check('real HubConnection: authoritative 401 refresh stops hub permanently with zero reconnect loop', async () => {
  const tokenA1 = makeJwt({ sub: 'user-A', exp: Math.floor(Date.now() / 1000) + 600 });
  const hubServer = createFakeLongPollHubServer({ acceptedToken: () => tokenA1 });
  handler = (c) => {
    const hubRes = hubServer.handleCall(c);
    if (hubRes) return hubRes;
    if (c.url.endsWith('/api/auth/refresh')) {
      return json({ code: 'Auth_InvalidOrExpiredRefreshToken' }, 401);
    }
    return json({}, 404);
  };

  const onExpired = () => clientState.resetClientState();
  win.addEventListener('auth:session-expired', onExpired);
  try {
    storeAuthTokenResponse({ accessToken: tokenA1, accessTokenExpiresAtUtc: isoIn(10 * 60_000) });
    const lifecycle = hubs.createHubLifecycle({
      onConnectedChange: () => {},
      closeRecoveryDelaysMs: [10, 20, 40],
    });
    const connection = hubServer.buildConnection('https://app.test/hubs/dashboard?nestId=n1', lifecycle);
    lifecycle.attachAndStart(connection);

    await waitUntil(() => connection.state === signalR.HubConnectionState.Connected);

    hubServer.sendCloseToAll('Connection closed because authentication expired.', false);
    await new Promise((r) => setTimeout(r, 90));

    assert.equal(refreshCalls().length, 1);
    assert.equal(expiredEvents, 1);
    assert.equal(hubs.trackedHubConnectionCount(), 0);
    assert.equal(connection.state, signalR.HubConnectionState.Disconnected);
    assert.equal(hubServer.negotiatedTokens.length, 1, 'must NOT renegotiate after 401 refresh');
  } finally {
    win.removeEventListener('auth:session-expired', onExpired);
    hubServer.abortAllPolls();
  }
});

await check('real HubConnection: logout during pending close-recovery timer cancels recovery', async () => {
  const tokenA1 = makeJwt({ sub: 'user-A', exp: Math.floor(Date.now() / 1000) + 600 });
  const tokenA2 = makeJwt({ sub: 'user-A', exp: Math.floor(Date.now() / 1000) + 900 });
  const hubServer = createFakeLongPollHubServer({ acceptedToken: () => tokenA1 });
  handler = (c) => {
    const hubRes = hubServer.handleCall(c);
    if (hubRes) return hubRes;
    if (c.url.endsWith('/api/auth/refresh')) {
      return json({ accessToken: tokenA2, accessTokenExpiresAtUtc: isoIn(15 * 60_000) });
    }
    return json({}, 404);
  };

  storeAuthTokenResponse({ accessToken: tokenA1, accessTokenExpiresAtUtc: isoIn(10 * 60_000) });
  const lifecycle = hubs.createHubLifecycle({
    onConnectedChange: () => {},
    closeRecoveryDelaysMs: [40, 80],
  });
  const connection = hubServer.buildConnection('https://app.test/hubs/notifications', lifecycle);
  lifecycle.attachAndStart(connection);
  await waitUntil(() => connection.state === signalR.HubConnectionState.Connected);

  hubServer.sendCloseToAll('Connection closed because authentication expired.', false);
  await new Promise((r) => setTimeout(r, 10));
  clientState.resetClientState();
  await new Promise((r) => setTimeout(r, 90));

  assert.equal(refreshCalls().length, 0, 'no refresh after logout');
  assert.equal(hubServer.negotiatedTokens.length, 1, 'no reconnect after logout');
  assert.equal(hubs.trackedHubConnectionCount(), 0);
  hubServer.abortAllPolls();
});

await check('identity switch on refresh (different JWT sub): resets client state and rejects other user token', async () => {
  const tokenUserA = makeJwt({ sub: 'user-A', exp: Math.floor(Date.now() / 1000) + 600 });
  const tokenUserB = makeJwt({ sub: 'user-B', exp: Math.floor(Date.now() / 1000) + 900 });
  const cache = new Map([['nest-A:expense', ['cat-A']]]);
  clientState.registerClientStateReset('subMismatchCache', () => cache.clear());

  let hubStopped = false;
  hubs.trackHubConnection({ stop: async () => void (hubStopped = true) });
  storeAuthTokenResponse({ accessToken: tokenUserA, accessTokenExpiresAtUtc: isoIn(10 * 60_000) });
  localStore.setItem('ninho-weather-preferences', '{"manualCity":"Cidade-A"}');
  pendingInvite.setPendingInviteToken('INVITE-A');

  // Tab 2 logged in as user-B, replacing the shared HttpOnly refresh cookie.
  handler = () => json({ accessToken: tokenUserB, accessTokenExpiresAtUtc: isoIn(15 * 60_000) });

  const token = await getFreshAccessToken({ rejectToken: tokenUserA });
  assert.equal(token, '', 'must NOT return user B token to user A tab');
  assert.equal(authSession.getAccessToken(), null, 'must NOT store user B token in memory');
  assert.equal(expiredEvents, 1, 'must notify UI once to clear React state');
  assert.equal(cache.size, 0, 'module caches must be cleared on identity switch');
  assert.ok(hubStopped, 'open hubs must be stopped on identity switch');
  assert.equal(hubs.trackedHubConnectionCount(), 0);
  assert.equal(localStore.getItem('ninho-weather-preferences'), null, 'per-user storage must be cleared');
  assert.equal(pendingInvite.getPendingInviteToken(), null, 'pending invite must be cleared');
});

await check('VerifyEmail error classification: clears token on definitive 4xx, keeps on transient failures', () => {
  assert.equal(authService.isDefinitiveEmailVerificationError({ code: 'Auth_EmailVerificationTokenInvalid' }), true);
  assert.equal(authService.isDefinitiveEmailVerificationError({ status: 400 }), true);
  assert.equal(authService.isDefinitiveEmailVerificationError({ status: 404 }), true);
  assert.equal(authService.isDefinitiveEmailVerificationError({ status: 410 }), true);

  assert.equal(authService.isDefinitiveEmailVerificationError({ status: 408 }), false);
  assert.equal(authService.isDefinitiveEmailVerificationError({ status: 429 }), false);
  assert.equal(authService.isDefinitiveEmailVerificationError({ status: 500 }), false);
  assert.equal(authService.isDefinitiveEmailVerificationError({ status: 503 }), false);
  assert.equal(authService.isDefinitiveEmailVerificationError(new TypeError('Failed to fetch')), false);
  assert.equal(authService.isDefinitiveEmailVerificationError(null), false);
});

// ── Password policy (15–128 new passwords; login unrestricted) ─────────────────

await check('password policy 15–128 for new passwords, login unrestricted, all 3 locales updated', () => {
  const base = { firstName: 'a', lastName: 'b', email: 'a@b.co', username: 'abc' };
  assert.equal(RegisterRequestSchema.safeParse({ ...base, password: 'a'.repeat(14) }).success, false);
  assert.equal(RegisterRequestSchema.safeParse({ ...base, password: 'a'.repeat(15) }).success, true);
  assert.equal(RegisterRequestSchema.safeParse({ ...base, password: 'x'.repeat(128) }).success, true);
  assert.equal(RegisterRequestSchema.safeParse({ ...base, password: 'x'.repeat(129) }).success, false);

  assert.equal(ResetPasswordRequestSchema.safeParse({ token: 't', newPassword: 'a'.repeat(14) }).success, false);
  assert.equal(ResetPasswordRequestSchema.safeParse({ token: 't', newPassword: 'a'.repeat(15) }).success, true);
  assert.equal(ResetPasswordRequestSchema.safeParse({ token: 't', newPassword: 'a'.repeat(129) }).success, false);

  // Change password: short currentPassword allowed for legacy accounts; newPassword requires 15–128.
  assert.equal(
    changePasswordSchema.safeParse({
      currentPassword: 'old',
      newPassword: 'a'.repeat(14),
      confirmPassword: 'a'.repeat(14),
    }).success,
    false
  );
  assert.equal(
    changePasswordSchema.safeParse({
      currentPassword: 'old',
      newPassword: 'a'.repeat(15),
      confirmPassword: 'a'.repeat(15),
    }).success,
    true
  );

  // Login MUST NOT enforce minimum length > 1 so existing accounts keep logging in.
  assert.equal(LoginRequestSchema.safeParse({ usernameOrEmail: 'user', password: 'x' }).success, true);
  assert.equal(LoginRequestSchema.safeParse({ usernameOrEmail: 'user', password: 'old8char' }).success, true);
  assert.equal(LoginRequestSchema.safeParse({ usernameOrEmail: 'user', password: '' }).success, false);

  // i18n error + UI hint messages reflect 15 across pt-BR, en-US, es-ES
  for (const lang of ['pt-BR', 'en-US', 'es-ES'] as const) {
    const errMsg = getErrorMessageByCode('Password_TooShort', lang) ?? '';
    assert.match(errMsg, /\b15\b/, `Password_TooShort (${lang}) must mention 15: ${errMsg}`);
    const hint = translateUiKey('auth.passwordPolicyHint', lang);
    assert.match(hint, /\b15\b/, `auth.passwordPolicyHint (${lang}) must mention 15: ${hint}`);
    assert.match(hint, /\b128\b/, `auth.passwordPolicyHint (${lang}) must mention 128: ${hint}`);
  }
});

// ── T-18 hygiene checks (DATA_MODE, safeUrl, production console hygiene) ──────

await check('resolveEnvironment honors VITE_ENVIRONMENT first and falls back to Vercel/Vite build metadata', () => {
  assert.equal(resolveEnvironment({}), 'development');
  assert.equal(resolveEnvironment({ DEV: true }), 'development');
  assert.equal(resolveEnvironment({ MODE: 'staging' }), 'staging');
  assert.equal(resolveEnvironment({ PROD: true }), 'production');
  assert.equal(resolveEnvironment({ MODE: 'production' }), 'production');
  // Vercel automatic env fallback (even when vercel.json runs build:production)
  assert.equal(resolveEnvironment({ MODE: 'production', PROD: true, VITE_VERCEL_ENV: 'preview' }), 'staging');
  assert.equal(resolveEnvironment({ MODE: 'production', PROD: true, VITE_VERCEL_ENV: 'production' }), 'production');
  assert.equal(resolveEnvironment({ MODE: 'production', PROD: true, VITE_VERCEL_ENV: 'development' }), 'development');
  assert.equal(
    resolveEnvironment({ MODE: 'production', PROD: true, VITE_VERCEL_ENV: 'production', VITE_VERCEL_TARGET_ENV: 'staging' }),
    'staging'
  );
  // Explicit VITE_ENVIRONMENT always wins over Vercel/Vite defaults
  assert.equal(
    resolveEnvironment({ MODE: 'production', PROD: true, VITE_VERCEL_ENV: 'production', VITE_ENVIRONMENT: 'staging' }),
    'staging'
  );
  assert.equal(
    resolveEnvironment({ MODE: 'development', VITE_VERCEL_ENV: 'preview', VITE_ENVIRONMENT: 'production' }),
    'production'
  );
  assert.equal(resolveEnvironment({ VITE_ENVIRONMENT: ' PROD ' }), 'production');
  assert.equal(resolveEnvironment({ VITE_ENVIRONMENT: 'homolog' }), 'staging');
});

await check('DATA_MODE fails closed in VITE_ENVIRONMENT=production and never defaults to mock in prod', () => {
  assert.equal(resolveDataMode({}), 'mock');
  assert.equal(resolveDataMode({ DEV: true }), 'mock');
  assert.equal(resolveDataMode({ PROD: true }), 'api');
  assert.equal(resolveDataMode({ MODE: 'production' }), 'api');
  assert.equal(resolveDataMode({ VITE_ENVIRONMENT: 'production' }), 'api');
  assert.equal(resolveDataMode({ PROD: true, VITE_DATA_MODE: 'invalid' }), 'api');
  // Production environment MUST fail closed to 'api' even if VITE_DATA_MODE=mock is set
  assert.equal(resolveDataMode({ VITE_ENVIRONMENT: 'production', PROD: true, VITE_DATA_MODE: 'mock' }), 'api');
  assert.equal(resolveDataMode({ VITE_ENVIRONMENT: 'production', MODE: 'production', VITE_DATA_MODE: ' MOCK ' }), 'api');
  assert.equal(resolveDataMode({ VITE_ENVIRONMENT: 'production', VITE_DATA_MODE: 'mock' }), 'api');
  // Storybook build (PROD: true + VITE_DATA_MODE: 'mock', without VITE_ENVIRONMENT=production) keeps working
  assert.equal(resolveDataMode({ PROD: true, MODE: 'production', VITE_DATA_MODE: 'mock' }), 'mock');
  assert.equal(resolveDataMode({ DEV: true, VITE_DATA_MODE: 'api' }), 'api');

  // No service may bypass config.ts with raw `VITE_DATA_MODE !== 'api'`
  const servicesDir = path.join(rootDir, 'src/services');
  for (const entry of fs.readdirSync(servicesDir, { withFileTypes: true })) {
    if (!entry.isFile() || !entry.name.endsWith('.ts')) continue;
    const src = read(`src/services/${entry.name}`);
    assert.ok(
      !/VITE_DATA_MODE\s*!==\s*['"]api['"]/.test(src),
      `src/services/${entry.name} bypasses DATA_MODE from config.ts`
    );
  }
});

await check('toSafeAttachmentUrl allows only https:, same-origin relative and same-origin blob:', () => {
  const origin = 'https://ninho.carrijoga.com.br';
  assert.equal(toSafeAttachmentUrl('https://cdn.example.com/file.pdf', origin), 'https://cdn.example.com/file.pdf');
  assert.equal(toSafeAttachmentUrl('/attachments/123.pdf', origin), '/attachments/123.pdf');
  assert.equal(toSafeAttachmentUrl(`blob:${origin}/uuid-1`, origin), `blob:${origin}/uuid-1`);

  const blocked = [
    '',
    '   ',
    '#',
    'javascript:alert(1)',
    '  JaVaScRiPt:alert(1)',
    'java\tscript:alert(1)',
    'data:text/html,<script>alert(1)</script>',
    'vbscript:msgbox(1)',
    'http://insecure.example.com/file.pdf',
    'file:///etc/passwd',
    '//evil.example.com/x',
    '/\\evil.example.com/x',
    'blob:https://evil.example.com/uuid-2',
    'blob:null/uuid-3',
  ];
  for (const bad of blocked) {
    assert.equal(toSafeAttachmentUrl(bad, origin), null, `must reject ${JSON.stringify(bad)}`);
  }
});

// AST-based lexical guard check: catches console.table/trace/dir, bracket access,
// window.console/globalThis.console, destructuring/aliasing, and post-block leaks.
function isDevGuardExpr(expr: ts.Expression, sf: ts.SourceFile): boolean {
  let current: ts.Expression = expr;
  while (ts.isParenthesizedExpression(current)) current = current.expression;
  const text = current.getText(sf).replace(/\s+/g, '');
  if (
    text === 'import.meta.env.DEV' ||
    text === 'import.meta.env?.DEV' ||
    text === 'env.DEV'
  ) {
    return true;
  }
  if (ts.isBinaryExpression(current) && current.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) {
    return isDevGuardExpr(current.left, sf) || isDevGuardExpr(current.right, sf);
  }
  return false;
}

function isInsideDevGuard(node: ts.Node, sf: ts.SourceFile): boolean {
  let child: ts.Node = node;
  let parent: ts.Node | undefined = node.parent;
  while (parent) {
    if (ts.isIfStatement(parent) && parent.thenStatement === child && isDevGuardExpr(parent.expression, sf)) {
      return true;
    }
    if (
      ts.isBinaryExpression(parent) &&
      parent.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken &&
      parent.right === child &&
      isDevGuardExpr(parent.left, sf)
    ) {
      return true;
    }
    if (
      ts.isConditionalExpression(parent) &&
      parent.whenTrue === child &&
      isDevGuardExpr(parent.condition, sf)
    ) {
      return true;
    }
    child = parent;
    parent = parent.parent;
  }
  return false;
}

function findUnguardedConsoleRefs(filePath: string, sourceText: string): string[] {
  const sf = ts.createSourceFile(filePath, sourceText, ts.ScriptTarget.Latest, true);
  const violations: string[] = [];

  const isConsoleReference = (node: ts.Node): boolean => {
    if (ts.isPropertyAccessExpression(node) && node.name.text === 'console') {
      const target = node.expression.getText(sf);
      return target === 'window' || target === 'globalThis' || target === 'self';
    }
    if (!ts.isIdentifier(node) || node.text !== 'console') return false;
    const p = node.parent;
    // Ignore non-value positions: property names (`foo.console`, `{ console: 1 }`), type refs, imports
    if (ts.isPropertyAccessExpression(p) && p.name === node) return false;
    if (ts.isPropertyAssignment(p) && p.name === node) return false;
    if (ts.isPropertySignature(p) && p.name === node) return false;
    if (ts.isTypeReferenceNode(p)) return false;
    return true;
  };

  const visit = (node: ts.Node) => {
    if (isConsoleReference(node) && !isInsideDevGuard(node, sf)) {
      const { line } = sf.getLineAndCharacterOfPosition(node.getStart(sf));
      violations.push(`${filePath}:${line + 1}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return violations;
}

await check('AST console hygiene: no unguarded console refs in src/ (including table/window.console/destructuring)', () => {
  // Self-test that the AST checker catches every bypass pattern
  assert.equal(
    findUnguardedConsoleRefs('t.ts', 'if (import.meta.env.DEV) { console.log(1); }\nconsole.error(2);').length,
    1,
    'must catch leak right after a closed DEV block'
  );
  assert.equal(findUnguardedConsoleRefs('t.ts', 'console.table(x);').length, 1, 'must catch console.table');
  assert.equal(findUnguardedConsoleRefs('t.ts', 'window.console.warn(x);').length, 1, 'must catch window.console');
  assert.equal(findUnguardedConsoleRefs('t.ts', 'const { error } = console; error(x);').length, 1, 'must catch destructured console');
  assert.equal(findUnguardedConsoleRefs('t.ts', 'if (import.meta.env.DEV && flag) { console.warn(1); }').length, 0);

  const turnstileSrc = read('src/components/common/TurnstileWidget.tsx');
  assert.ok(!/console\.log/.test(turnstileSrc), 'Turnstile console.log must be removed');

  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
      d.isDirectory() ? walk(path.join(dir, d.name)) : [path.join(dir, d.name)]
    );
  const unguarded: string[] = [];
  for (const fullPath of walk(path.join(rootDir, 'src'))) {
    if (!/\.(ts|tsx)$/.test(fullPath) || /\.stories\.(ts|tsx)$/.test(fullPath)) continue;
    const rel = path.relative(rootDir, fullPath).replace(/\\/g, '/');
    unguarded.push(...findUnguardedConsoleRefs(rel, fs.readFileSync(fullPath, 'utf8')));
  }
  assert.deepEqual(unguarded, [], `unguarded console refs found: ${unguarded.join(', ')}`);
});

await check('invite requiring a verified e-mail is classified by code and kept', () => {
  assert.equal(
    pendingInvite.classifyInviteError({ code: 'Nest_InviteRequiresVerifiedEmail', status: 403 }),
    'email_not_verified'
  );
  assert.equal(
    pendingInvite.classifyInviteError({ code: 'User_EmailVerificationRequired', status: 403 }),
    'email_not_verified'
  );
});

// ── Fase 5: 413 uploads, 403 User_EmailVerificationRequired, registro neutro, login, pré-checagens ──

await check('HTTP 413 ErrorResponse(File_TooLarge) and bare 413 surface as normal ApiError without session expiry', async () => {
  storeAuthTokenResponse({ accessToken: 'ALIVE-413', accessTokenExpiresAtUtc: isoIn(600_000) });

  // 1) JSON ErrorResponse(File_TooLarge, 413) from API
  handler = () => json({ code: 'File_TooLarge', message: 'File exceeds size limit.', status: 413 }, 413);
  const form1 = new FormData();
  form1.append('file', new Blob(['x'], { type: 'image/png' }), 'big.png');
  await assert.rejects(
    () => httpClient.postForm('/api/users/me/profile-picture', form1),
    (err: unknown) => {
      assert.ok(err instanceof ApiError);
      assert.equal(err.status, 413);
      assert.equal(err.code, 'File_TooLarge');
      assert.equal(err.message, getErrorMessageByCode('File_TooLarge', getCurrentLanguage()));
      return true;
    }
  );

  // 2) Bare 413 from proxy/edge without JSON body still gets File_TooLarge translated message
  handler = () => new Response('', { status: 413 });
  const form2 = new FormData();
  form2.append('file', new Blob(['x'], { type: 'text/csv' }), 'big.csv');
  await assert.rejects(
    () => httpClient.postForm('/api/shopping-item/list-1/upload', form2),
    (err: unknown) => {
      assert.ok(err instanceof ApiError);
      assert.equal(err.status, 413);
      assert.equal(err.message, getErrorMessageByCode('File_TooLarge', getCurrentLanguage()));
      return true;
    }
  );

  assert.equal(refreshCalls().length, 0, '413 must never trigger token refresh');
  assert.equal(expiredEvents, 0, '413 must never expire session');
  assert.equal(authSession.getAccessToken(), 'ALIVE-413');
});

await check('HTTP 403 User_EmailVerificationRequired on gated nest routes never logs out or expires session', async () => {
  storeAuthTokenResponse({ accessToken: 'UNVERIFIED-SESSION', accessTokenExpiresAtUtc: isoIn(600_000) });
  handler = () =>
    json(
      { code: 'User_EmailVerificationRequired', message: 'E-mail verification required.', status: 403 },
      403
    );

  const gatedCalls: Array<() => Promise<unknown>> = [
    () => httpClient.post('/api/nests/create', { name: 'Casa' }),
    () => httpClient.post('/api/nests/join/ABC123'),
    () => httpClient.get('/api/nests/code', 'nest-1'),
    () => httpClient.post('/api/nests/regenerate-code', undefined, { nestId: 'nest-1' }),
    () => httpClient.post('/api/nests/invite/a%40b.co', undefined, { nestId: 'nest-1' }),
    () => httpClient.post('/api/nests/resend-invite/inv-1', undefined, { nestId: 'nest-1' }),
  ];

  for (const call of gatedCalls) {
    await assert.rejects(call, (err: unknown) => {
      assert.ok(err instanceof ApiError);
      assert.equal(err.status, 403);
      assert.equal(err.code, 'User_EmailVerificationRequired');
      assert.equal(isEmailVerificationRequiredError(err), true);
      assert.equal(
        err.message,
        getErrorMessageByCode('User_EmailVerificationRequired', getCurrentLanguage())
      );
      return true;
    });
  }

  assert.equal(refreshCalls().length, 0, '403 User_EmailVerificationRequired must not trigger refresh');
  assert.equal(expiredEvents, 0, '403 User_EmailVerificationRequired must not fire auth:session-expired');
  assert.equal(authSession.getAccessToken(), 'UNVERIFIED-SESSION', 'in-memory token must survive 403');

  // Negative cases for isEmailVerificationRequiredError
  assert.equal(isEmailVerificationRequiredError({ code: 'Nest_InviteRequiresVerifiedEmail', status: 403 }), true);
  assert.equal(isEmailVerificationRequiredError({ code: 'Auth_CsrfValidationFailed', status: 403 }), false);
  assert.equal(isEmailVerificationRequiredError({ code: 'Nest_InsufficientRole', status: 400 }), false);
  assert.equal(isEmailVerificationRequiredError(null), false);

  // UI wiring: modals reuse EmailVerificationNotice + resendVerificationEmail
  for (const rel of ['src/components/modals/CreateNestModal.tsx', 'src/components/modals/NestManagerModal.tsx']) {
    const src = read(rel);
    assert.match(src, /EmailVerificationNotice/, `${rel} must render EmailVerificationNotice`);
    assert.match(src, /isEmailVerificationRequiredError/, `${rel} must classify User_EmailVerificationRequired`);
  }
  assert.match(read('src/components/common/EmailVerificationNotice.tsx'), /resendVerificationEmail\(\)/);
});

await check('register: 201 empty body does not auto-login or create session; UI uses neutral check-email copy', async () => {
  handler = () => new Response(null, { status: 201 });
  const result = await authService.register({
    firstName: 'Ana',
    lastName: 'Silva',
    username: 'ana.silva',
    email: 'ana@example.com',
    password: 'a very strong passphrase 123',
    locale: 1,
  });
  assert.equal(result, undefined, '201 empty body returns void');
  assert.equal(authSession.getAccessToken(), null, 'register must NEVER create a session or auto-login');
  assert.equal(refreshCalls().length, 0);
  noTokenInStorage('ana@example.com');

  // API input bounds mirrored in schema
  const valid = {
    firstName: 'Ana',
    lastName: 'Silva',
    username: 'ana',
    email: 'ana@example.com',
    password: 'a very strong passphrase 123',
  };
  assert.equal(RegisterRequestSchema.safeParse({ ...valid, firstName: 'x'.repeat(101) }).success, false);
  assert.equal(RegisterRequestSchema.safeParse({ ...valid, lastName: 'x'.repeat(101) }).success, false);
  assert.equal(RegisterRequestSchema.safeParse({ ...valid, username: 'x'.repeat(101) }).success, false);
  assert.equal(RegisterRequestSchema.safeParse({ ...valid, email: `${'a'.repeat(246)}@test.com` }).success, false);

  // UI neutral post-registration state across all 3 locales; no account-created claim or User_AlreadyExists dependency
  const registerSrc = read('src/pages/Register.tsx');
  assert.ok(!registerSrc.includes('Conta criada com sucesso'), 'Register.tsx must not claim account was created');
  assert.ok(!registerSrc.includes('User_AlreadyExists'), 'Register.tsx must not depend on User_AlreadyExists');
  assert.match(registerSrc, /auth\.registerSubmittedTitle/);
  assert.match(registerSrc, /auth\.registerSubmittedDescription/);
  for (const lang of ['pt-BR', 'en-US', 'es-ES'] as const) {
    const title = translateUiKey('auth.registerSubmittedTitle', lang);
    const desc = translateUiKey('auth.registerSubmittedDescription', lang);
    assert.match(title, /e-?mail|correo/i, `registerSubmittedTitle (${lang}) must refer to e-mail`);
    assert.ok(!/(criada|created|creada)/i.test(`${title} ${desc}`), `neutral copy (${lang}) must not claim creation`);
  }
});

await check('login: User_CredentialsInvalid mentions temporary lockout and UI does not branch on User_AccountLocked', async () => {
  handler = () => json({ code: 'User_CredentialsInvalid', message: 'Invalid credentials.', status: 400 }, 400);
  await assert.rejects(
    () => authService.login({ usernameOrEmail: 'locked@example.com', password: 'correct-password' }),
    (err: unknown) => {
      assert.ok(err instanceof ApiError);
      assert.equal(err.status, 400);
      assert.equal(err.code, 'User_CredentialsInvalid');
      assert.match(err.message, /bloquead|block|bloque/i);
      return true;
    }
  );
  assert.equal(authSession.getAccessToken(), null);
  assert.equal(refreshCalls().length, 0);

  for (const lang of ['pt-BR', 'en-US', 'es-ES'] as const) {
    assert.match(getErrorMessageByCode('User_CredentialsInvalid', lang) ?? '', /bloquead|block|bloque/i);
    assert.ok(getErrorMessageByCode('User_AccountLocked', lang), `User_AccountLocked translation kept (${lang})`);
    assert.ok(getErrorMessageByCode('User_AlreadyExists', lang), `User_AlreadyExists translation kept (${lang})`);
  }

  const walk = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
      d.isDirectory() ? walk(path.join(dir, d.name)) : [path.join(dir, d.name)]
    );
  for (const dir of ['src/pages', 'src/components']) {
    for (const fullPath of walk(path.join(rootDir, dir))) {
      if (!/\.(ts|tsx)$/.test(fullPath)) continue;
      const content = fs.readFileSync(fullPath, 'utf8');
      assert.ok(!content.includes('User_AccountLocked'), `${fullPath} must not depend on User_AccountLocked`);
      assert.ok(!content.includes('User_AlreadyExists'), `${fullPath} must not depend on User_AlreadyExists`);
    }
  }
});

await check('upload pre-checks mirror API policy (attachment 10 MiB, profile 5 MiB, shopping CSV 2 MiB) and block oversize network calls', async () => {
  const MiB = 1024 * 1024;
  const { validateUploadFile } = uploadValidation;

  // Attachment policy (10 MiB; PDF/PNG/JPEG/GIF/WebP)
  assert.deepEqual(validateUploadFile({ name: 'receipt.pdf', size: 10 * MiB, type: 'application/pdf' }, 'attachment'), { ok: true });
  assert.deepEqual(validateUploadFile({ name: 'photo.webp', size: 1024, type: 'image/webp' }, 'attachment'), { ok: true });
  assert.deepEqual(validateUploadFile({ name: 'receipt.pdf', size: 10 * MiB + 1, type: 'application/pdf' }, 'attachment'), { ok: false, code: 'File_TooLarge' });
  assert.deepEqual(validateUploadFile({ name: 'empty.pdf', size: 0, type: 'application/pdf' }, 'attachment'), { ok: false, code: 'File_FileEmpty' });
  assert.deepEqual(validateUploadFile({ name: 'script.svg', size: 100, type: 'image/svg+xml' }, 'attachment'), { ok: false, code: 'File_InvalidType' });
  assert.deepEqual(validateUploadFile({ name: 'spoof.png', size: 100, type: 'application/pdf' }, 'attachment'), { ok: false, code: 'File_InvalidType' });
  assert.deepEqual(validateUploadFile({ name: 'CON.pdf', size: 100, type: 'application/pdf' }, 'attachment'), { ok: false, code: 'File_InvalidName' });
  assert.deepEqual(validateUploadFile({ name: '.hidden.png', size: 100, type: 'image/png' }, 'attachment'), { ok: false, code: 'File_InvalidName' });
  assert.deepEqual(validateUploadFile({ name: 'bad\u0000name.png', size: 100, type: 'image/png' }, 'attachment'), { ok: false, code: 'File_InvalidName' });

  // Profile picture policy (5 MiB; PNG/JPEG/GIF/WebP only — no PDF)
  assert.deepEqual(validateUploadFile({ name: 'avatar.jpg', size: 5 * MiB, type: 'image/jpeg' }, 'profilePicture'), { ok: true });
  assert.deepEqual(validateUploadFile({ name: 'avatar.jpg', size: 5 * MiB + 1, type: 'image/jpeg' }, 'profilePicture'), { ok: false, code: 'File_TooLarge' });
  assert.deepEqual(validateUploadFile({ name: 'doc.pdf', size: 1024, type: 'application/pdf' }, 'profilePicture'), { ok: false, code: 'File_InvalidType' });
  assert.deepEqual(validateUploadFile({ name: 'vec.svg', size: 1024, type: 'image/svg+xml' }, 'profilePicture'), { ok: false, code: 'File_InvalidType' });

  // Shopping CSV policy (2 MiB; .csv only — no .txt/.xlsx)
  assert.deepEqual(validateUploadFile({ name: 'items.csv', size: 2 * MiB, type: 'text/csv' }, 'shoppingCsv'), { ok: true });
  assert.deepEqual(validateUploadFile({ name: 'items.csv', size: 512, type: 'application/vnd.ms-excel' }, 'shoppingCsv'), { ok: true });
  assert.deepEqual(validateUploadFile({ name: 'items.csv', size: 512, type: '' }, 'shoppingCsv'), { ok: true });
  assert.deepEqual(validateUploadFile({ name: 'items.csv', size: 2 * MiB + 1, type: 'text/csv' }, 'shoppingCsv'), { ok: false, code: 'File_TooLarge' });
  assert.deepEqual(validateUploadFile({ name: 'items.txt', size: 512, type: 'text/plain' }, 'shoppingCsv'), { ok: false, code: 'File_InvalidType' });
  assert.deepEqual(validateUploadFile({ name: 'items.xlsx', size: 512, type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }, 'shoppingCsv'), { ok: false, code: 'File_InvalidType' });

  // Service-level enforcement: oversize/invalid files NEVER hit fetch; valid files send FormData via postForm
  handler = () => new Response(null, { status: 200 });
  const fakeFile = (name: string, size: number, type: string): File =>
    Object.defineProperty(new File(['x'], name, { type }), 'size', { value: size });

  await assert.rejects(
    () => settingsService.uploadAvatar(fakeFile('huge.png', 5 * MiB + 1, 'image/png')),
    (err: unknown) => err instanceof ApiError && err.code === 'File_TooLarge' && err.status === 413
  );
  await assert.rejects(
    () => settingsService.uploadAvatar(fakeFile('doc.pdf', 1024, 'application/pdf')),
    (err: unknown) => err instanceof ApiError && err.code === 'File_InvalidType'
  );
  await assert.rejects(
    () => shoppingService.uploadShoppingItems('list-1', fakeFile('huge.csv', 2 * MiB + 1, 'text/csv')),
    (err: unknown) => err instanceof ApiError && err.code === 'File_TooLarge' && err.status === 413
  );
  await assert.rejects(
    () => shoppingService.uploadShoppingItems('list-1', fakeFile('list.txt', 100, 'text/plain')),
    (err: unknown) => err instanceof ApiError && err.code === 'File_InvalidType'
  );
  assert.equal(calls.length, 0, 'invalid/oversize files must NEVER send an HTTP request');

  // Valid profile picture sends FormData (not JSON.stringify)
  await settingsService.uploadAvatar(new File(['png'], 'avatar.png', { type: 'image/png' }));
  assert.equal(calls.length, 1);
  assert.ok(calls[0].url.endsWith('/api/users/me/profile-picture'));
  assert.ok(calls[0].body instanceof FormData, 'uploadAvatar must send FormData via postForm');

  // Valid shopping CSV sends FormData
  handler = () => new Response(null, { status: 201 });
  await shoppingService.uploadShoppingItems('list-1', new File(['a;1'], 'items.csv', { type: 'text/csv' }), 'nest-1');
  assert.equal(calls.length, 2);
  assert.ok(calls[1].url.endsWith('/api/shopping-item/list-1/upload'));
  assert.ok(calls[1].body instanceof FormData, 'uploadShoppingItems must send FormData');
});

if (failures > 0) {
  console.error(`\n[ERRO] ${failures} teste(s) de sessão falharam.`);
  process.exit(1);
}
console.log('\nTodos os testes de sessão/autenticação passaram.');
