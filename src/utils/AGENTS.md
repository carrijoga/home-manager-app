# src/utils/AGENTS.md

Helpers de domínio (cálculo, agrupamento, formatação). Funções puras: recebem dados e devolvem resultado, sem efeitos colaterais e sem ler contexto. Complementa o `AGENTS.md` da raiz; em conflito, a raiz prevalece.

## Files

| File | Examples of exports | Purpose |
|---|---|---|
| `dashboardMetrics.ts` | `calculatePercentageChange`, `getLastNMonths`, `groupExpensesByMonth`, `groupTasksByMonth`, `generateTrendData`, `calculateMonthlySavings`, `getTopExpenseCategory`, `getOverdueTasks`, `getMonthlyExpenseProjection` | Dashboard KPIs and trends |
| `financialUtils.ts` | e.g. `groupTransactionsByDay`, `calculateTransactionsTotals` | Financial grouping/totals for display |
| `formatters.ts` | `formatDate`, `formatDateTime`, `formatCurrency`, `getCurrentDateISO`, `isPastDate`, `daysDifference` | Display formatting |
| `errorUtils.ts` | `resolveErrorMessage` | Turn `ApiError`/unknown errors into translated messages |
| `greetings.ts` | `getDailyGreetingKey` | Greeting i18n key by time of day |
| `weatherIcon.ts` | `owmToWeatherIcon` | Map OpenWeather codes to app icons (see `docs/WEATHER_ICONS.md`) |

Leia o arquivo para a lista exata de exports; a tabela é um mapa.

## Rules

- Do not store metrics in global state — compute them where they are used, so they always reflect current data.
- Financial calculations here are for **presentation only**; balance/status rules are owned by the API (root `AGENTS.md` §3).
- Formatting:
  - `formatDate`/`formatDateTime` default to `getCurrentLanguage()`; in components pass `language` from `useTranslation()` (`formatDate(d, language)`) so text re-renders on language change.
  - `formatCurrency` is always BRL; punctuation follows the language (`R$ 1.234,56` pt-BR · `R$1,234.56` en-US).
  - `dashboardMetrics.ts` also has a local `formatCurrency(value, showCurrency)`; prefer `@/utils/formatters` for new code.

## Where to add things

1. Metrics or dashboard stats → `dashboardMetrics.ts`.
2. Financial math or grouping → `financialUtils.ts`.
3. Display formatting → `formatters.ts`.
4. Generic, non-domain helper → `src/lib/`.
