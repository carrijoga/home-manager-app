/**
 * Service worker (public/sw.js): navegações com segredos na URL nunca entram no Cache Storage.
 *
 * Carrega o sw.js real num contexto `vm` com `caches`/`fetch`/`self` simulados e dispara os eventos
 * install/activate/fetch. Roda com `npm run test:sw`.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const swSource = fs.readFileSync(path.join(rootDir, 'public/sw.js'), 'utf8');
const ORIGIN = 'https://app.test';

type Req = { url: string; method: string; mode: string; destination: string };

class FakeCache {
  entries = new Map<string, Response>();
  async put(req: string | Req, res: Response) {
    this.entries.set(new URL(typeof req === 'string' ? req : req.url, ORIGIN).href, res);
  }
  async match(req: string | Req) {
    return this.entries.get(new URL(typeof req === 'string' ? req : req.url, ORIGIN).href)?.clone();
  }
  async addAll(urls: string[]) {
    for (const u of urls) this.entries.set(new URL(u, ORIGIN).href, new Response('precached'));
  }
}

function createWorld(preexisting: Record<string, string[]> = {}) {
  const stores = new Map<string, FakeCache>();
  for (const [name, urls] of Object.entries(preexisting)) {
    const c = new FakeCache();
    urls.forEach((u) => c.entries.set(new URL(u, ORIGIN).href, new Response('old')));
    stores.set(name, c);
  }
  const caches = {
    async open(name: string) {
      if (!stores.has(name)) stores.set(name, new FakeCache());
      return stores.get(name)!;
    },
    async keys() {
      return [...stores.keys()];
    },
    async delete(name: string) {
      return stores.delete(name);
    },
    async match(req: string | Req) {
      for (const c of stores.values()) {
        const hit = await c.match(req);
        if (hit) return hit;
      }
      return undefined;
    },
  };
  const listeners = new Map<string, (event: unknown) => void>();
  let online = true;
  const self = {
    location: { origin: ORIGIN, href: `${ORIGIN}/sw.js` },
    addEventListener: (type: string, fn: (event: unknown) => void) => listeners.set(type, fn),
    skipWaiting: async () => {},
    clients: { claim: async () => {} },
  };
  const context = vm.createContext({
    self,
    caches,
    URL,
    Response,
    Promise,
    console: { log() {}, warn() {}, error() {} },
    fetch: async () => {
      if (!online) throw new TypeError('offline');
      return new Response('<html>shell</html>', { status: 200 });
    },
  });
  vm.runInContext(swSource, context);

  const settle = () => new Promise((r) => setTimeout(r, 10));
  async function lifecycle(type: 'install' | 'activate') {
    let pending: Promise<unknown> = Promise.resolve();
    listeners.get(type)!({ waitUntil: (p: Promise<unknown>) => (pending = p) });
    await pending;
    await settle();
  }
  async function navigate(urlPath: string, mode = 'navigate', destination = 'document') {
    const request: Req = { url: new URL(urlPath, ORIGIN).href, method: 'GET', mode, destination };
    let responded: Promise<Response | undefined> | undefined;
    listeners.get('fetch')!({ request, respondWith: (p: Promise<Response | undefined>) => (responded = p) });
    const res = await responded;
    await settle();
    return res;
  }
  const allKeys = () => [...stores.entries()].flatMap(([name, c]) => [...c.entries.keys()].map((k) => `${name} ${k}`));
  return {
    stores,
    lifecycle,
    navigate,
    allKeys,
    setOnline: (v: boolean) => (online = v),
    cacheNames: () => [...stores.keys()],
    // Top-level `const` of a script is not a property of the context: evaluate it there.
    get: (name: string) => vm.runInContext(name, context) as string,
  };
}

let failures = 0;
async function check(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    console.log(`[PASS] ${name}`);
  } catch (err) {
    failures++;
    console.error(`[FAIL] ${name}`, err);
  }
}

const SENSITIVE = [
  '/recovery-password?token=SECRET1',
  '/reset-password?token=SECRET2',
  '/verify-email?token=SECRET3',
  '/invite?token=SECRET4',
  '/auth/google/callback?returnUrl=/dashboard',
  '/verify-email',
  '/invite',
  '/Recovery-Password',
  '/auth/google/callback',
];

await check('navigations with secrets or on sensitive routes are never cached', async () => {
  const w = createWorld();
  await w.lifecycle('install');
  const before = w.allKeys();
  for (const url of SENSITIVE) {
    const res = await w.navigate(url);
    assert.equal(res?.status, 200, url);
  }
  const added = w.allKeys().filter((k) => !before.includes(k));
  assert.deepEqual(added, [], `cached: ${added.join(', ')}`);
  assert.ok(!w.allKeys().some((k) => /SECRET|token=/.test(k)));
});

await check('any navigation with a query string is not cached', async () => {
  const w = createWorld();
  await w.navigate('/financial?month=2026-12');
  await w.navigate('/login?authError=User_Google_EmailNotVerified');
  assert.deepEqual(w.allKeys(), []);
});

await check('a clean navigation refreshes the app shell under "/" only (never under its own URL)', async () => {
  const w = createWorld();
  await w.navigate('/dashboard');
  assert.deepEqual(w.allKeys(), [`${w.get('RUNTIME_CACHE')} ${ORIGIN}/`]);
});

await check('offline: any navigation (even with a token) is served the shell, never a per-URL entry', async () => {
  const w = createWorld();
  await w.lifecycle('install');
  w.setOnline(false);
  for (const url of ['/financial?x=1', '/recovery-password?token=ABC', '/tasks']) {
    const res = await w.navigate(url);
    assert.ok(res, url);
    assert.equal(await res.text(), 'precached', url);
  }
});

await check('cache version bumped and activate deletes older caches (which may hold tokens)', async () => {
  const w = createWorld({
    'ninho-v5': ['/'],
    'ninho-runtime-v5': ['/recovery-password?token=OLD-SECRET', '/verify-email?token=OLD2'],
    'some-other-cache': ['/x'],
  });
  assert.notEqual(w.get('CACHE_NAME'), 'ninho-v5');
  assert.notEqual(w.get('RUNTIME_CACHE'), 'ninho-runtime-v5');
  await w.lifecycle('install');
  await w.lifecycle('activate');
  assert.deepEqual(w.cacheNames(), [w.get('CACHE_NAME')]);
  assert.ok(!w.allKeys().some((k) => k.includes('SECRET') || k.includes('OLD2')));
});

await check('same-origin non-navigation GETs with a query are not cached; cross-origin assets are', async () => {
  const w = createWorld();
  await w.navigate('/manifest.json?token=x', 'cors', '');
  await w.navigate('/logo.png?token=y', 'no-cors', 'image');
  assert.deepEqual(w.allKeys(), []);
  await w.navigate('https://fonts.googleapis.com/css2?family=Manrope', 'no-cors', 'style');
  assert.equal(w.allKeys().length, 1);
});

if (failures > 0) {
  console.error(`\n[ERRO] ${failures} teste(s) do service worker falharam.`);
  process.exit(1);
}
console.log('\nTodos os testes do service worker passaram.');
