/**
 * Isolamento entre usuários nos contexts React (NotificationContext, OnboardingContext) e no
 * listener do hub de notificações.
 *
 * Renderiza os providers reais com `react-dom/client` contra um DOM mínimo simulado (os componentes
 * de prova devolvem `null`, então nenhum nó de DOM é criado). O usuário vem de um `AppContext`
 * controlado pelo teste. Roda com `npm run test:client-isolation`.
 */
import assert from 'node:assert/strict';

// ── DOM mínimo (antes de importar React DOM, sonner etc.) ───────────────────────

const g = globalThis as Record<string, unknown>;
class FakeNode extends EventTarget {
  nodeType = 1;
  nodeName = 'DIV';
  tagName = 'DIV';
  style: Record<string, string> = {};
  childNodes: unknown[] = [];
  parentNode: unknown = null;
  ownerDocument: unknown;
  appendChild<T>(child: T) {
    this.childNodes.push(child);
    return child;
  }
  removeChild<T>(child: T) {
    return child;
  }
  insertBefore<T>(child: T) {
    return child;
  }
  setAttribute() {}
  removeAttribute() {}
}
const doc = new FakeNode() as FakeNode & Record<string, unknown>;
doc.nodeType = 9;
doc.createElement = (tag?: string) => {
  const el = Object.assign(new FakeNode(), { ownerDocument: doc });
  if (tag === 'a') {
    let resolved = '';
    Object.defineProperty(el, 'href', {
      get: () => resolved,
      set: (val: string) => {
        resolved = new URL(val, 'https://app.test/').href;
      },
    });
  }
  return el;
};
doc.createTextNode = (data: string) => ({ nodeType: 3, data });
doc.documentElement = new FakeNode();
doc.body = new FakeNode();
doc.head = new FakeNode();
doc.getElementsByTagName = () => [doc.head];
doc.activeElement = null;
doc.getSelection = () => null;
doc.defaultView = g;

class MemoryStorage {
  private map = new Map<string, string>();
  get length() {
    return this.map.size;
  }
  key(i: number) {
    return [...this.map.keys()][i] ?? null;
  }
  getItem(k: string) {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.map.set(k, String(v));
  }
  removeItem(k: string) {
    this.map.delete(k);
  }
  clear() {
    this.map.clear();
  }
}

Object.assign(g, {
  document: doc,
  window: g,
  HTMLIFrameElement: class {},
  getSelection: () => null,
  matchMedia: () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  }),
  localStorage: new MemoryStorage(),
  sessionStorage: new MemoryStorage(),
  IS_REACT_ACT_ENVIRONMENT: true,
  __NINHO_TEST_ENV__: { VITE_DATA_MODE: 'mock', VITE_API_URL: 'https://app.test' },
});
if (!g.navigator) g.navigator = { userAgent: 'node' };

const React = await import('react');
const { act, createElement: h } = React;
const { createRoot } = await import('react-dom/client');
const { MemoryRouter } = await import('react-router-dom');
const { AppContext } = await import('@/contexts/AppContext');
const { NotificationProvider, useNotifications } = await import('@/contexts/NotificationContext');
const { OnboardingProvider, useOnboarding } = await import('@/contexts/OnboardingContext');
const { subscribeToNotifications, RECEIVE_NOTIFICATION_EVENT, useNotificationRealtime } = await import(
  '@/hooks/useNotificationRealtime'
);
const { useSignalR } = await import('@/hooks/useSignalR');
const { trackedHubConnectionCount } = await import('@/services/api/hubConnections');
const { resetClientState } = await import('@/services/clientState');
const signalR = await import('@microsoft/signalr');

type AppUser = import('@/types').AppUser;
type AppNotification = import('@/types').AppNotification;

const note = (id: string): AppNotification => ({
  notificationId: id,
  title: `title ${id}`,
  message: `message ${id}`,
  type: 0,
  isRead: false,
  isEnabled: true,
});
const userA: AppUser = { id: 'user-A', name: 'A', callmeby: 'A', email: 'a@x.co', notifications: [note('A-1')] };
const userB: AppUser = { id: 'user-B', name: 'B', callmeby: 'B', email: 'b@x.co', notifications: [] };

let notif: ReturnType<typeof useNotifications>;
let onboarding: ReturnType<typeof useOnboarding>;
function Probe() {
  notif = useNotifications();
  onboarding = useOnboarding();
  return null;
}

function appValue(user: AppUser | null) {
  // Only the fields the providers under test read; the rest is never called here.
  return { user, sessionChecked: true } as unknown as React.ContextType<typeof AppContext>;
}

const root = createRoot(doc.createElement() as unknown as Element);
async function renderAs(user: AppUser | null) {
  await act(async () => {
    root.render(
      h(
        MemoryRouter,
        { initialEntries: ['/settings'] },
        h(
          AppContext.Provider,
          { value: appValue(user) },
          h(NotificationProvider, null, h(OnboardingProvider, null, h(Probe)))
        )
      )
    );
  });
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
}

async function openEverythingAsCurrentUser() {
  await act(async () => {
    notif.openCenter();
    onboarding.openInitialModal();
    onboarding.startTour('dashboard', true);
  });
  assert.equal(notif.isCenterOpen, true);
  assert.equal(onboarding.isInitialModalOpen, true);
  assert.equal(onboarding.activeTour?.id, 'dashboard');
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

await check('logout (user → null) closes the notification center, modal and tour, and drops notifications', async () => {
  await renderAs(userA);
  assert.deepEqual(notif.notifications.map((n) => n.notificationId), ['A-1']);
  await openEverythingAsCurrentUser();
  await renderAs(null);
  assert.deepEqual(notif.notifications, []);
  assert.equal(notif.isCenterOpen, false);
  assert.equal(onboarding.isInitialModalOpen, false);
  assert.equal(onboarding.activeTour, null);
  assert.equal(onboarding.currentStepIndex, 0);
});

await check('direct switch A → B (no logout in between) carries nothing of A', async () => {
  await renderAs(userA);
  await openEverythingAsCurrentUser();
  await act(async () => {
    notif.pushNotification(note('A-realtime'));
  });
  await renderAs(userB);
  assert.deepEqual(notif.notifications, []);
  assert.equal(notif.isCenterOpen, false);
  assert.equal(onboarding.isInitialModalOpen, false);
  assert.equal(onboarding.activeTour, null);
});

await check('same user re-rendered (profile reload) keeps its UI state', async () => {
  await renderAs(userA);
  await act(async () => {
    notif.openCenter();
  });
  await renderAs({ ...userA, name: 'A renamed' });
  assert.equal(notif.isCenterOpen, true);
});

await check('notification hub listener: off() on cleanup and late events after cleanup are ignored', () => {
  const handlers = new Map<string, (raw: Record<string, unknown>) => void>();
  const offCalls: string[] = [];
  const connection = {
    on: (event: string, fn: (raw: Record<string, unknown>) => void) => void handlers.set(event, fn),
    off: (event: string, fn: (raw: Record<string, unknown>) => void) => {
      if (handlers.get(event) === fn) offCalls.push(event);
    },
  };
  const received: AppNotification[] = [];
  const cleanup = subscribeToNotifications(connection, (n) => received.push(n));
  const handler = handlers.get(RECEIVE_NOTIFICATION_EVENT)!;
  handler({ NotificationId: 'n1', Title: 'T', Message: 'M', Type: 2 });
  assert.equal(received.length, 1);
  assert.equal(received[0].notificationId, 'n1');
  assert.equal(received[0].type, 2);
  cleanup();
  assert.deepEqual(offCalls, [RECEIVE_NOTIFICATION_EVENT]);
  handler({ notificationId: 'late-from-A' }); // event already in flight on the old connection
  assert.equal(received.length, 1, 'late event after cleanup must be dropped');
});

await check('useSignalR and useNotificationRealtime hooks track real HubConnections and stop on resetClientState', async () => {
  const origFetch = globalThis.fetch;
  // Return 503 on negotiate so the real HubConnection never hits the network.
  globalThis.fetch = (async () => new Response('', { status: 503 })) as typeof fetch;
  g.location = { href: 'https://app.test/', origin: 'https://app.test', pathname: '/', search: '', hash: '' };
  try {
    resetClientState();
    assert.equal(trackedHubConnectionCount(), 0);

    let genericHandle: ReturnType<typeof useSignalR> | null = null;
    let notifHandle: ReturnType<typeof useNotificationRealtime> | null = null;
    function HubProbe({ userKey, url }: { userKey: string | null; url: string | null }) {
      genericHandle = useSignalR(url);
      notifHandle = useNotificationRealtime({ enabled: Boolean(userKey), userKey });
      return null;
    }

    const hubRoot = createRoot(doc.createElement() as unknown as Element);
    await act(async () => {
      hubRoot.render(h(HubProbe, { userKey: 'user-A', url: 'https://app.test/hubs/dashboard?nestId=n1' }));
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });

    assert.ok(genericHandle!.connectionRef.current instanceof signalR.HubConnection);
    assert.ok(notifHandle!.connectionRef.current instanceof signalR.HubConnection);
    assert.equal(trackedHubConnectionCount(), 2, 'both hooks must track their HubConnection');

    // Logout / session-expired reset must stop both real connections immediately.
    resetClientState();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });
    assert.equal(trackedHubConnectionCount(), 0, 'resetClientState must untrack and stop both hubs');
    assert.equal(genericHandle!.connectionRef.current?.state, signalR.HubConnectionState.Disconnected);
    assert.equal(notifHandle!.connectionRef.current?.state, signalR.HubConnectionState.Disconnected);

    await act(async () => hubRoot.unmount());
  } finally {
    globalThis.fetch = origFetch;
  }
});

await act(async () => root.unmount());

if (failures > 0) {
  console.error(`\n[ERRO] ${failures} teste(s) de isolamento falharam.`);
  process.exit(1);
}
console.log('\nTodos os testes de isolamento entre usuários passaram.');
