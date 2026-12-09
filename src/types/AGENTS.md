# src/types/AGENTS.md

**Camada 2 do sistema de tipos** — tipos de domínio do app, derivados dos contratos de `src/schemas/` (mais ricos que eles). Complementa o `AGENTS.md` da raiz; em conflito, a raiz prevalece.

## Files

| File | Content |
|---|---|
| `index.ts` | Domain types, enums and transformation helpers (main file) |
| `onboarding.ts` | Onboarding types |
| `jsx-modules.d.ts` | Ambient declarations for module typing |

## index.ts (highlights — read the file for the full list)

- Enums/constants: `Priority` (display labels) and `ApiPriority` (numeric API levels) — both exist to bridge the backend's numeric enum and the UI's labels; `TaskStatus` + `TASK_STATUS_LABELS`; `ModuleId` / `ModuleIds` (route/module identifiers — add new modules here); `PriorityLevels`; `AppPaymentMethod`; `FutureItemStatus` (legacy; there is no FutureItems module or service today).
- Types: `AppUser`, `Notice`, `Task` (category comes from the unified tree: `CategorySummaryResponse | null`, scope Task), `AppShopping*`, re-exported paginated types.
- Transformations: e.g. `userProfileToAppUser()`.

## Schema vs. type

| Layer | Where | What | Used by |
|---|---|---|---|
| 1 — API contract | `src/schemas/` | Raw API shape (Zod) | Services, right after the response |
| 2 — App domain | `src/types/` | Enriched frontend types | Components, contexts |

Flow: `API response → Schema.safeParse() → transform (e.g. userProfileToAppUser) → app type → component`.

## Rules

- Components use app types, never raw schema types.
- No computed values stored in types — compute locally.
- Enums are exhaustive — extend the enum instead of hardcoding strings. API enums themselves live in `src/schemas/enums.ts`.
- Shared domain types live here, not scattered across component files (module-private types may stay in the module, e.g. `modules/Shopping/types.ts`).
