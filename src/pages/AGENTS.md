# src/pages/AGENTS.md

Páginas públicas/standalone e páginas de configuração. As páginas de feature (Dashboard, Tasks, Financial…) ficam em `src/components/modules/`. Complementa o `AGENTS.md` da raiz; em conflito, a raiz prevalece.

## Pages

| File | Route | Description |
|---|---|---|
| `Login.tsx` | `/login` | Email/password + Google OAuth login (reference for auth forms) |
| `Register.tsx` | `/register` | Account registration |
| `ResetPassword.tsx` | `/reset-password`, `/recovery-password` | Password reset/recovery (token read into state and stripped from the URL before paint; body `{ token, newPassword }`) |
| `VerifyEmail.tsx` | `/verify-email` | E-mail confirmation link (`?token=` captured and stripped in `main.tsx` before React mounts, posted once to `POST /api/auth/email/verify`) |
| `GoogleCallback.tsx` | `/auth/google/callback` | Return from the backend-driven Google login (session obtained by refresh) |
| `InviteAccept.tsx` | `/invite` | Nest invitation validation and join |
| `NotFound.tsx` | `/404`, `*` | Not found |
| `Changelog.tsx` | `/changelog`, `/settings/changelog` (protected) | Version changelog |
| `settings/CategoriesSettings.tsx` (+ `settings/categories/`) | `/settings/categories` (protected) | Unified category management |

## Route registration

All routes live in `src/App.tsx`. Protected routes are children of the `/` route wrapped by `RequireAuth` (`src/components/common/RequireAuth.tsx`), which redirects unauthenticated visitors to `/login`. Module pages use `lazy()` + `Suspense` with a skeleton fallback.

Auth and standalone flow pages (`/login`, `/register`, `/reset-password`, `/recovery-password`, `/verify-email`, `/auth/google/callback`, `/invite`) do **not** use `RequireAuth`; auth pages redirect to the dashboard when the user is already authenticated.

## Google OAuth flow (backend-driven, Fase 4)

1. `Login.tsx` shows "Continuar com o Google" only when `GET /api/auth/providers` returns `{ google: true }` (`authService.getAuthProviders`). There are no `VITE_GOOGLE_*` variables.
2. Click → top-level navigation to `${API}/api/auth/google?returnUrl=<local path>` (`authService.buildGoogleLoginUrl`; `returnUrl` always passes `toSafeLocalPath` from `@/lib/safeRedirect`). The backend runs OAuth (state, PKCE, secret).
3. Success: backend sets the HttpOnly refresh cookie and redirects to `/auth/google/callback?returnUrl=<local>`. `GoogleCallback.tsx` validates `returnUrl` again (`toSafeLocalPath`, fallback `/dashboard`), calls `authService.completeGoogleLogin()` (reset client state keeping the pending invite, then `POST /api/auth/refresh`), loads the profile and navigates (pending invite first, then `returnUrl`). No token ever travels in the URL.
4. Failure: backend redirects to `/login?authError=<ErrorCode>`; `Login.tsx` shows the translated message for known codes only (generic text otherwise) and strips the parameter.

## Invitation flow (`InviteAccept.tsx`)

Two kinds of link reach `/invite`:

- `/invite?code=ABC123` — the nest's short join code (`nestService.joinNestByCode`).
- `/invite?token=...` — a personal e-mail invite. The token is a secret:
  1. On load the page moves it to `sessionStorage` (`pending_invite_token`, helpers in `@/lib/pendingInvite`) and removes it from the address bar with a `replace` navigation. It is never put back in a URL (Login/Register/GoogleCallback send the user to plain `/invite`, which reads it from `sessionStorage`) and never logged. Legacy `?inviteToken=` on Login/Register is captured and stripped the same way.
  2. Accept is `nestService.acceptInvite(token)` → `POST /api/nests/invites/accept` with `{ token }` in the body (the old `accept-invite/{token}` route is deprecated in the API and no longer used).
  3. The outcome is decided by the API error **code** (`classifyInviteError`), never by message text: `Nest_UserAlreadyMember`/`User_AlreadyInNest` → already a member; `NestInvite_RecipientMismatch` → sign in with the invited e-mail (offers switching account); `Nest_InviteRequiresVerifiedEmail` → confirm the e-mail first (offers "resend confirmation" via `POST /api/auth/email/resend` and "try again"; the invite is kept); `Nest_JoinAttemptsExceeded` or HTTP 429 → try later; `NestInvite_NotFoundInvite` (unknown, used, revoked or expired) and other 400/404 codes → invalid.
  4. The pending token/code is cleared from `sessionStorage` on success, already-member and invalid; it is kept on recipient mismatch, unverified e-mail, rate limit and transient (network/5xx/401) failures.
  5. Logout (`authService.logout`, `AppContext.clearUser`) and session expiry clear both pending keys through `resetClientState()`, so a pending invite never carries over to the next account in the tab. Login and the Google callback call `resetClientState({ keepPendingInvite: true })`: the invite was opened in this tab by the person signing in. The only exception is the "sign in with another account" button on a recipient mismatch, which re-stores the token after logging out.
  6. A link with both `?code=` and `?token=` is a code invite: the token is dropped (not stored) and removed from the URL.
  7. On a transient failure of an e-mail invite the page offers "try again" with the same token instead of "try another code".

Mudanças em fluxos de autenticação/convite são **Críticas** (root `AGENTS.md` §9) e exigem revisão de segurança.
