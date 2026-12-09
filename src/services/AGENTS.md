# src/services/AGENTS.md

Todo acesso a dados passa por esta pasta. Componentes nunca chamam `fetch` diretamente nem importam `src/mocks/data.ts`. Complementa o `AGENTS.md` da raiz; em conflito, a raiz prevalece.

## Dual-mode pattern (mandatory)

Every service function branches on `DATA_MODE` from `./api/config` (`VITE_DATA_MODE`, default `'mock'`):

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
| `api/config.ts` | `ENVIRONMENT`, `DATA_MODE`, `API_BASE_URL` (`VITE_API_URL`, default `''` = relative URLs through the Vite dev proxy) |
| `api/endpoints.ts` | `ENDPOINTS` — every API route and hub URL. No inline URLs elsewhere |
| `api/httpClient.ts` | `httpClient`, `ApiError`, `tokenStorage` |

`httpClient`: `credentials: 'include'`; single shared refresh promise on 401 via `/api/auth/refresh`; 10 s `AbortController` timeout; `ApiError` with status, status text and backend payload. It also keeps tokens in `localStorage` via `tokenStorage` and sends `Authorization: Bearer` — changing auth/token handling is **Crítica** (root §9, §12).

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
