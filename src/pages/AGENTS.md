# src/pages/AGENTS.md

Páginas públicas/standalone e páginas de configuração. As páginas de feature (Dashboard, Tasks, Financial…) ficam em `src/components/modules/`. Complementa o `AGENTS.md` da raiz; em conflito, a raiz prevalece.

## Pages

| File | Route | Description |
|---|---|---|
| `Login.tsx` | `/login` | Email/password + Google OAuth login (reference for auth forms) |
| `Register.tsx` | `/register` | Account registration |
| `ResetPassword.tsx` | `/reset-password`, `/recovery-password` | Password reset/recovery |
| `GoogleCallback.tsx` | `/auth/google/callback` | Handles the Google OAuth redirect |
| `InviteAccept.tsx` | `/invite` | Nest invitation validation and join |
| `NotFound.tsx` | `/404`, `*` | Not found |
| `Changelog.tsx` | `/changelog`, `/settings/changelog` (protected) | Version changelog |
| `settings/CategoriesSettings.tsx` (+ `settings/categories/`) | `/settings/categories` (protected) | Unified category management |

## Route registration

All routes live in `src/App.tsx`. Protected routes are children of the `/` route wrapped by `RequireAuth` (`src/components/common/RequireAuth.tsx`), which redirects unauthenticated visitors to `/login`. Module pages use `lazy()` + `Suspense` with a skeleton fallback.

Auth and standalone flow pages (`/login`, `/register`, `/reset-password`, `/recovery-password`, `/auth/google/callback`, `/invite`) do **not** use `RequireAuth`; auth pages redirect to the dashboard when the user is already authenticated.

## Google OAuth flow

1. "Entrar com Google" on `Login.tsx` → Google consent screen (only when `VITE_GOOGLE_ENABLED`/`VITE_GOOGLE_CLIENT_ID` are configured).
2. Google redirects to `/auth/google/callback` with `?code=...`.
3. `GoogleCallback.tsx` sends the code through `authService`.
4. On success, redirect to the dashboard.

## Invitation flow (`InviteAccept.tsx`)

Two kinds of link reach `/invite`:

- `/invite?code=ABC123` — the nest's short join code (`nestService.joinNestByCode`).
- `/invite?token=...` — a personal e-mail invite. The token is a secret:
  1. On load the page moves it to `sessionStorage` (`pending_invite_token`, helpers in `@/lib/pendingInvite`) and removes it from the address bar with a `replace` navigation. It is never put back in a URL (Login/Register/GoogleCallback send the user to plain `/invite`, which reads it from `sessionStorage`) and never logged. Legacy `?inviteToken=` on Login/Register is captured and stripped the same way.
  2. Accept is `nestService.acceptInvite(token)` → `POST /api/nests/invites/accept` with `{ token }` in the body (the old `accept-invite/{token}` route is deprecated in the API and no longer used).
  3. The outcome is decided by the API error **code** (`classifyInviteError`), never by message text: `Nest_UserAlreadyMember`/`User_AlreadyInNest` → already a member; `NestInvite_RecipientMismatch` → sign in with the invited e-mail (offers switching account); `Nest_JoinAttemptsExceeded` or HTTP 429 → try later; `NestInvite_NotFoundInvite` (unknown, used, revoked or expired) and other 400/404 codes → invalid.
  4. The pending token/code is cleared from `sessionStorage` on success, already-member and invalid; it is kept on recipient mismatch, rate limit and transient (network/5xx/401) failures.
  5. Logout (`authService.logout`, `AppContext.clearUser`) and session expiry clear both pending keys (`clearPendingInvite`), so a pending invite never carries over to the next account in the tab. The only exception is the "sign in with another account" button on a recipient mismatch, which re-stores the token after logging out.
  6. A link with both `?code=` and `?token=` is a code invite: the token is dropped (not stored) and removed from the URL.
  7. On a transient failure of an e-mail invite the page offers "try again" with the same token instead of "try another code".

Mudanças em fluxos de autenticação/convite são **Críticas** (root `AGENTS.md` §9) e exigem revisão de segurança.
