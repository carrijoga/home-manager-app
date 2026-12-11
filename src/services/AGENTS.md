# src/services/AGENTS.md

Todo acesso a dados passa por esta pasta. Componentes nunca chamam `fetch` diretamente nem importam `src/mocks/data.ts`. Complementa o `AGENTS.md` da raiz; em conflito, a raiz prevalece.

## Dual-mode pattern (mandatory)

Every service function branches on `DATA_MODE` from `./api/config` (`VITE_DATA_MODE`; defaults to `'mock'` in dev and fails safe to `'api'` in production builds):

```ts
import { mockThings } from '../mocks/data';
import { DATA_MODE } from './api/config';
import { ENDPOINTS } from './api/endpoints';
import { httpClient } from './api/httpClient';

export async function listThings(): Promise<Thing[]> {
  if (DATA_MODE === 'mock') {
    return new Promise((resolve) => setTimeout(() => resolve(mockThings), 100));
  }
  const raw = await httpClient.get(ENDPOINTS.things.list);
  const parsed = ThingListSchema.safeParse(raw);
  // handle !parsed.success explicitly; never .parse()
  return parsed.success ? parsed.data.map(apiToThing) : [];
}
```

Follow the error/fallback handling of the closest existing service (e.g. `taskService.ts` maps with `apiToTask` after `safeParse`). The ~100 ms mock delay intentionally simulates latency — keep it.

## HTTP client & endpoints (`api/`)

| File | Role |
|---|---|
| `api/config.ts` | `ENVIRONMENT`, `resolveEnvironment`, `IS_PRODUCTION`, `IS_STAGING`, `IS_DEVELOPMENT`, `DATA_MODE`, `API_BASE_URL` (`VITE_API_URL`, default `''` = relative URLs through the Vite dev proxy) |
| `api/endpoints.ts` | `ENDPOINTS` — every API route and hub URL. No inline URLs elsewhere |
| `api/httpClient.ts` | `httpClient`, `ApiError`, `getFreshAccessToken`, `storeAuthTokenResponse`, `CSRF_HEADER` |
| `api/authSession.ts` | In-memory session: access token + expiry, epoch, legacy-key removal, `notifySessionExpired` (once) |
| `api/hubConnections.ts` | Registry & lifecycle of open SignalR connections (`trackHubConnection`, `stopAllHubConnections`, `createHubLifecycle`) |
| `api/config.ts` | Reads `import.meta.env`; outside Vite (tsx test scripts only) falls back to `globalThis.__NINHO_TEST_ENV__` |
| `clientState.ts` | `resetClientState()` and `registerClientStateReset(name, fn)` for module caches |

`httpClient`: `credentials: 'include'`; `Authorization: Bearer` from the **in-memory** session (`api/authSession.ts`) — no token is ever written to `localStorage`/`sessionStorage`; single shared refresh promise on 401 via `POST /api/auth/refresh` (no body, header `X-Ninho-CSRF: 1`, cookie only); one retry, no refresh loop — a failed refresh calls `notifySessionExpired()` (one `auth:session-expired` event per session); 10 s timeout; `ApiError` with status, status text and backend payload. Changing auth/token handling is **Crítica** (root §9, §12). Contract: `../ninhoapp-api/Docs/SECURITY-REMEDIATION-PLAN-AUTH.md`.

### Session lifecycle

- Page load: `authService.checkSession()` removes legacy `ninho_*` token keys and restores the session with a refresh (no cookie → anonymous, not "expired").
- Login / Google callback: `resetClientState({ keepPendingInvite: true })`, then store `{ accessToken, accessTokenExpiresAtUtc }` in memory. A `refreshToken` in a response body is ignored.
- Logout clears the in-memory token **before** `POST /api/auth/logout` (no body, CSRF header) and calls `resetClientState()` in `finally`; a failed POST is absorbed (the local session ends anyway). Session expiry and user switch also call `resetClientState()`: clears the in-memory token (and invalidates in-flight refreshes by epoch), stops SignalR connections, runs registered module-cache resets (e.g. `clearCategoryCache`), removes personal `localStorage` data (`ninho-weather-preferences`, `ninho-notification-preferences`, `ninho_market_mode_onboarding_v1`, every `ninho_onboarding_*`) and the pending invite.
- Session epoch: the shared refresh promise is bound to the epoch it started in (never reused after a reset). `baseRequest` and `getFreshAccessToken` capture the epoch at start; if it changed (logout/user switch) there is no refresh, no retry (which would carry the next user's Bearer) and no session-expired event.
- A new module-level cache holding user/nest data must register its reset with `registerClientStateReset`.
- SignalR connections use `createHubLifecycle` (async `getFreshAccessToken` renewing when missing, < 60 s left, or after server `CloseOnAuthenticationExpiration`; epoch-bound bounded reconnect; tracked via `trackHubConnection` so logout/session-expired stops them without reconnect loops).

## Services

`authService`, `bankAccountService`, `calendarService`, `categoryService` (unified tree: expense, income, shopping, task), `dashboardService`, `financialService` (transactions, goals, recurrences), `globalSearchService`, `nestService` (nests, invitations, members), `noticeService`, `notificationService`, `onboardingService`, `paymentCardService` (cards, statements), `settingsService`, `shoppingService` (lists, items, replicate list to another month), `taskService`, `userService`, `versionService`, `weatherService`.

## Adding a service

1. Endpoints in `api/endpoints.ts`.
2. Zod schema in `src/schemas/` mirroring `docs/api.json`.
3. `<feature>Service.ts` with mock and API branches; map to app types (`src/types/`) after `safeParse`.
4. Mock data in `src/mocks/data.ts`.
5. Wire to `AppContext` only if the data is truly global.

## Error handling

Services throw `ApiError` (or return the documented fallback); callers handle it. Do not swallow errors silently. Surface them at the component level via `useToastNotifications`/`sonner`, translating messages through `@/utils/errorUtils` and `src/i18n/errors/`.
