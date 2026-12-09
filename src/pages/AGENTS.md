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

1. The user opens an invite link (`/invite?code=...`).
2. The page validates the invitation through `nestService`.
3. Shows nest details and lets the user accept.
4. On acceptance, updates the active nest and redirects to the dashboard.

Mudanças em fluxos de autenticação/convite são **Críticas** (root `AGENTS.md` §9) e exigem revisão de segurança.
