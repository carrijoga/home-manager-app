# src/lib/AGENTS.md

Helpers de baixo nível e módulos de configuração. Complementa o `AGENTS.md` da raiz; em conflito, a raiz prevalece.

## Files

| File | Main exports | Purpose |
|---|---|---|
| `utils.ts` | `cn()` | Tailwind class merging |
| `animations.ts` | `transitions`, `pageVariants`, `pageSlideVariants`, `cardVariants`, `listContainerVariants`, `listItemVariants`, `backdropVariants`, `modalVariants`, `toastVariants`, `accordionVariants`, `buttonVariants`, `checkboxVariants`, `postItVariants`, `taskVariants`, `carouselVariants`, `fadeVariants`, `fadeUpVariants`, `scaleVariants`, `usePrefersReducedMotion`, `getTransition`, `animatePresenceProps`, `getStaggerDelay` | Shared Framer Motion variants and helpers |
| `avatarUtils.ts` | `toAvatarSrc` | Resolve avatar identifiers to image sources |
| `nestIcons.tsx` | `NEST_ICON_MAP`, `CURATED_NEST_ICONS`, `getIconComponent`, Koboyo icon helpers | Nest icon mapping/rendering |
| `notificationPreferences.ts` | `getNotificationPreferences`, `saveNotificationPreferences`, storage key / updated-event constants | Notification preferences in `localStorage` |
| `weatherPreferences.ts` | `getWeatherPreferences`, `saveWeatherPreferences`, storage key / updated-event constants | Weather preferences in `localStorage` |
| `categories.ts` | category helpers | Unified category tree helpers (checked by `npm run test:categories`) |
| `taskCategories.ts` | e.g. `toCategorySummary` | Task-category mapping (checked by `npm run test:task-categories`) |
| `composeRefs.ts` | `useComposedRefs` | Merge multiple refs |
| `preventDoubleClick.ts` | `initGlobalClickProtection` | Global double-submit protection |
| `safeRedirect.ts` | `toSafeLocalPath`, `DEFAULT_AFTER_LOGIN_PATH` | Accepts only local SPA paths as redirect targets (validates the normalized path: rejects `//x`, `\\x`, `https://x`, encoded variants, `.`/`..` segments; blocklist is case-insensitive) |
| `zodConfig.ts` | — (efeito colateral) | Zod `jitless` para a CSP sem `'unsafe-eval'`; deve ser o primeiro import de `main.tsx` |
| `safeUrl.ts` | `toSafeAttachmentUrl` | Validates external/attachment URLs before `window.open`: allows only `https:`, same-origin relative paths (without `//`/`\`) and same-origin `blob:`; rejects `javascript:`, `data:`, `http:` etc. |
| `urlSecrets.ts` | `readQueryParam`, `stripQueryParams`, `captureUrlSecrets`, `getCapturedUrlToken` | One-time tokens: `main.tsx` calls `captureUrlSecrets` before React mounts (reset/verify `?token=` kept in memory, `/invite?token=` and legacy `?inviteToken=` moved to the pending invite) and strips them with `history.replaceState` |
| `pendingInvite.ts` | `get/set/clearPendingInviteToken`, `get/set/clearPendingInviteCode`, `withoutParams`, `classifyInviteError` | Pending nest invite across the auth pages (`sessionStorage`, never in a URL) and code-based classification of accept/join errors (checked by `npm run test:nest-invites`) |

Leia o arquivo para a lista exata de exports antes de usar; esta tabela é um mapa, não a fonte da verdade.

## Where to add things

1. Framer Motion variant → `animations.ts` (not inline objects in components).
2. `localStorage` preference → extend the existing preference module or create a focused `*Preferences.ts` with the same get/save + event pattern. Never store secrets or tokens here.
3. Mapping utility → the relevant `*Utils.ts` / `*Icons.tsx`.
4. Generic UI helper → `utils.ts` or a new focused module. Domain/business helpers go to `src/utils/`.
