# src/mocks/AGENTS.md

Dados de mock para `VITE_DATA_MODE=mock` (o padrão quando a variável não está definida). Complementa o `AGENTS.md` da raiz; em conflito, a raiz prevalece.

## data.ts

Single file with named exports per entity — e.g. `MOCK_USER_ID`, `mockWeather`, `mockNotifications`, `mockNotices`, `mockTasks`, `mockShoppingCategories`, `mockShoppingLists`, `mockShoppingListDetails`, `mockExpenses`, `mockCategoryTree`, `mockTransactions`, `mockPaymentCards`, `mockBankAccounts`. Some services also keep small local mock constants (e.g. `authService`). There is no single `mockData` object.

## Usage

Only services import from here, inside the mock branch (`DATA_MODE === 'mock'`, from `src/services/api/config.ts`), with a simulated ~100 ms delay (some auth flows use 200 ms). Pattern: `src/services/AGENTS.md`.

## Adding mock data

1. Add a named export with realistic values that pass the corresponding Zod schema (`src/schemas/`).
2. Use consistent IDs across related entities (nest, members, owners).
3. Include timestamps and fields exactly as the API schema defines them.
4. Update every service that reads the entity.

## Rules

- Never import mocks in components, contexts or hooks — go through services.
- Keep mocks in sync with `src/schemas/`; a mock that fails `safeParse` is a bug.
- Mock mode is for development/Storybook only; production builds must use API mode.
- No real personal or financial data in mocks.
