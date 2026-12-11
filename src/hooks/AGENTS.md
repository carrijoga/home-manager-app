# src/hooks/AGENTS.md

Hooks compartilhados. Complementa o `AGENTS.md` da raiz; em conflito, a raiz prevalece. Use os hooks daqui em vez de duplicar lógica.

## Available hooks

| File | Export | Purpose |
|---|---|---|
| `usePrefersReducedMotion.ts` | `usePrefersReducedMotion()` → `boolean` | Accessibility: gate all motion |
| `use-toast-notifications.ts` | `useToastNotifications()` | Toasts: `showSuccess(message, options?)`, `showError(message, options?)` (and related helpers — see file) |
| `useDebounce.ts` | `useDebounce(value, delay?)` | Debounced value for search/filter inputs |
| `use-mobile.tsx` | `useIsMobile()` → `boolean` | Mobile breakpoint detection |
| `useTranslation.ts` | `useTranslation()` → `{ t, language, … }` | i18n in components (root §6.6) |
| `useSignalR.ts` | `useSignalR(url: string \| null)` → `{ connectionRef, isConnected }` | Generic SignalR connection; pass `null` to stay disconnected. Register handlers on `connectionRef.current`. Uses `createHubLifecycle` (in-memory `getFreshAccessToken`, bounded reconnect + `CloseOnAuthenticationExpiration` recovery, tracked so `resetClientState()` stops it without reconnect loops) |
| `useNotificationRealtime.ts` | `useNotificationRealtime({ enabled, userKey, onNotificationReceived })`, `subscribeToNotifications` | `/hubs/notifications` subscription; mounted only by `NotificationContext`, reconnects when `userKey` (user id) changes; listener removed with `off()` and ignores late events after cleanup |
| `useDashboardRealtime.ts` | `useDashboardRealtime(…)` | `/hubs/dashboard?nestId=` subscription |
| `useNestPresence.ts` | `useNestPresence(…)` | Online presence of nest members |
| `usePolling.ts` | `usePolling(…)` | Periodic polling; pauses while the tab is hidden |
| `useCategories.ts` | `useCategories(…)` | Unified category tree by scope (via `categoryService`) |
| `useEscapeScrollLock.ts` | `useEscapeScrollLock<T>()` | Callback ref that lets scrollable portaled lists scroll inside Dialog/Sheet scroll locks (see `src/components/AGENTS.md`) |
| `useWakeLock.ts` | `useWakeLock(…)` | Screen Wake Lock (e.g. Shopping market mode) |

Feature-specific hooks may live next to their module (e.g. `components/modules/Shopping/hooks/useShoppingRealtime.ts`).

## Usage notes

```ts
const { showSuccess, showError } = useToastNotifications();
showSuccess(t('tasks.saved'));
```

```ts
const debouncedTerm = useDebounce(searchTerm); // updates after the user stops typing
```

Hub URLs come from `@/services/api/endpoints` — do not build them inline or from removed env vars (`VITE_SIGNALR_URL` is not used).

## Adding a hook

1. Create `src/hooks/useFeature.ts` (`.ts`, or `.tsx` if it renders JSX).
2. Export the hook; no barrel — import directly: `import { useFeature } from '@/hooks/useFeature'`.
3. Add a row to the table above.
