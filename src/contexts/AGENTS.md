# src/contexts/AGENTS.md

Convenções locais de estado global. Complementa o `AGENTS.md` da raiz; em conflito, a raiz prevalece.

## Contexts

| File | Provider / hook | Holds |
|---|---|---|
| `AppContext.tsx` | `AppProvider` / `useApp()` | Session and user (`user`, `userLoading`, `sessionChecked`, `checkSession`, `loadUserProfile`, `clearUser`), nests (`activeNestId`, `setActiveNestId`, `refreshNests`, `createNest`, `updateNest`, `setDefaultNest`, `deleteNest`, `leaveNest`) and in-app notifications (`notifications`, `markAsRead`, `markAllAsRead`, `clearNotification`, `clearAllNotifications`, `pushNotification`). Read the file for the full value type. |
| `LoadingContext.tsx` | `LoadingProvider` / `useAppReady()` → `boolean` | App bootstrap readiness (splash screen) |
| `NotificationContext.tsx` | `NotificationProvider` / `useNotifications()` | Notification center state (realtime + service) |
| `OnboardingContext.tsx` | `OnboardingProvider` / `useOnboarding()` | Onboarding flow state |
| `ThemeContext.tsx` | `ThemeProvider` / `useTheme()` → `{ theme, setTheme, toggleTheme, isDark }` | `light` / `dark` / `system`, persisted in `localStorage` key `'ninho-theme'` |

Feature data (tasks, shopping, finances, notices…) is **not** in `AppContext`; modules load it through services.

## Rules

- Consume contexts only through their hooks (`useApp()`, `useTheme()`, …) — never `useContext(AppContext)` directly.
- Contexts must not import `src/mocks/data.ts`; data comes from services.
- Do not store derived/computed values in context — compute in the consumer.
- Keep contexts separate (theme, loading, notifications, onboarding are separate to avoid re-rendering the whole tree). Do not merge them into `AppContext`.
- Add to `AppContext` only state that is truly global; pair async data with a loading flag so consumers can render skeletons instead of blocking the page.
- On nest change, data from the previous nest must not leak into the new one (root `AGENTS.md` §3).
- On logout or user change (`user?.id`), `NotificationContext` and `OnboardingContext` reset their UI state (list, open center, welcome modal, active tour). The notifications hub (`useNotificationRealtime`) is mounted once, in `NotificationContext`, keyed by the user id (checked by `npm run test:client-isolation`).
- Changing `AppContext`'s shape or session/auth flow is **Complexa/Crítica** (root §9).
