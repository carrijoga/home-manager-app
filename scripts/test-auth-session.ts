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
const { getErrorMessageByCode } = await import('@/i18n/errors');
const pendingInvite = await import('@/lib/pendingInvite');
const { AuthTokenResponseSchema, ResetPasswordRequestSchema, RegisterRequestSchema } = await import(
  '@/schemas/auth'
);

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

await check('SignalR hooks use the async in-memory factory and are tracked for reset', () => {
  for (const file of ['src/hooks/useSignalR.ts', 'src/hooks/useNotificationRealtime.ts']) {
    const src = read(file);
    assert.match(src, /accessTokenFactory: getFreshAccessToken/, file);
    assert.match(src, /trackHubConnection\(connection\)/, file);
    assert.match(src, /untrack\(\);/, file);
  }
});

await check('password policy 8–128, no composition rules', () => {
  const base = { firstName: 'a', lastName: 'b', email: 'a@b.co', username: 'abc' };
  assert.equal(RegisterRequestSchema.safeParse({ ...base, password: '1234567' }).success, false);
  assert.equal(RegisterRequestSchema.safeParse({ ...base, password: 'abcdefgh' }).success, true);
  assert.equal(RegisterRequestSchema.safeParse({ ...base, password: 'x'.repeat(128) }).success, true);
  assert.equal(RegisterRequestSchema.safeParse({ ...base, password: 'x'.repeat(129) }).success, false);
  assert.equal(ResetPasswordRequestSchema.safeParse({ token: 't', newPassword: 'aaaaaaaa' }).success, true);
});

await check('invite requiring a verified e-mail is classified by code and kept', () => {
  assert.equal(
    pendingInvite.classifyInviteError({ code: 'Nest_InviteRequiresVerifiedEmail', status: 403 }),
    'email_not_verified'
  );
});

if (failures > 0) {
  console.error(`\n[ERRO] ${failures} teste(s) de sessão falharam.`);
  process.exit(1);
}
console.log('\nTodos os testes de sessão/autenticação passaram.');
