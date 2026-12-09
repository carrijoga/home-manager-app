# src/schemas/AGENTS.md

**Camada 1 do sistema de tipos** — o formato exato de requests/responses da API, conforme `docs/api.json`. É a fronteira de contrato entre backend e frontend. Complementa o `AGENTS.md` da raiz; em conflito, a raiz prevalece.

## Rules

- **Always `safeParse()`, never `.parse()`** — `.parse()` throws; `safeParse()` lets services handle errors.
- Schemas mirror `docs/api.json` exactly. When the API changes, update the schema first. Contract changes must be coordinated with `../ninhoapp-api` (root §3, §10).
- No frontend-only fields in schemas; app-specific shapes and transformations belong in `src/types/`.
- Export each schema and its inferred type from the same file:

```ts
export const ThingSchema = z.object({ ... });
export type Thing = z.infer<typeof ThingSchema>;
```

- Enums are declared only in `enums.ts` (`z.enum([...])` and label maps such as `PRIORITY_LABELS`). Import from there; do not redeclare values elsewhere.

## Files

| File | Covers |
|---|---|
| `auth.ts` | Login/register/refresh/reset shapes |
| `user.ts` | User profile and nest member shapes |
| `nest.ts` | Nests, invitations |
| `tasks.ts` | Tasks, task history, paged responses |
| `shopping.ts` | Shopping lists and items |
| `financial.ts` | Transactions, expenses/income, goals, recurrences |
| `bank-account.ts` | Bank accounts |
| `payment-card.ts` | Payment cards and statements |
| `category.ts` | Unified category tree (expense, income, shopping, task scopes) |
| `dashboard.ts` | Dashboard summaries |
| `notices.ts` | Notices (avisos) |
| `settingsSchemas.ts` | User/nest settings |
| `weather.ts` | Weather |
| `version.ts` | App/API version |
| `shared.ts` | `UuidSchema`, `DateTimeSchema`, `DateSchema`, `MoneySchema`, `MoneyRequestSchema`, `PaginatedResponseSchema(itemSchema)` (function), `PaginatedResponse` |
| `enums.ts` | Zod enums matching backend enums |
| `index.ts` | Barrel — exports auth, bank-account, category, dashboard, enums, financial, nest, payment-card, shared, shopping, user, version, weather. **Not** exported: `tasks`, `notices`, `settingsSchemas` (import those by path, e.g. `@/schemas/tasks`). |

Compose `shared.ts` building blocks instead of repeating field definitions.

## Relation to app types

Schemas produce the raw API shape. Services run `safeParse()` and map to app types (`src/types/`), e.g. `userProfileToAppUser()`. Components work with app types, never raw schema types.
