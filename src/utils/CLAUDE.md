# src/utils/CLAUDE.md

Domain-specific utility functions for business logic and data transformation.

## Files

| File                  | Purpose                                                                                   |
| --------------------- | ----------------------------------------------------------------------------------------- |
| `dashboardMetrics.ts` | Computes KPI metrics from task/financial/shopping data. Used by Dashboard module.         |
| `financialUtils.ts`   | Financial calculation helpers, balance computing, statement groupers, and formatters.   |
| `formatters.js`       | String formatting: currency, dates, names. General-purpose formatters.                    |

## dashboardMetrics.ts & financialUtils.ts

Transforms raw data into metrics and financial summaries:

```ts
import { calculateTaskMetrics, calculateFinancialMetrics } from '@/utils/dashboardMetrics';
import { calculateBalance, groupTransactionsByDate } from '@/utils/financialUtils';

const taskMetrics = calculateTaskMetrics(tasks, activeNestId);
// Returns: { completed, pending, overdue, completionRate }

const financialMetrics = calculateFinancialMetrics(expenses, dateRange);
// Returns: { totalSpent, byCategory, trend }
```

These are **pure functions** — they take data and return computed results. No side effects, no context reads.

### Usage in Components

Do NOT store metrics in global state. Compute them locally:

```ts
const Dashboard = () => {
  const { tasks } = useApp()
  const metrics = calculateTaskMetrics(tasks, activeNestId)

  return <MetricCard value={metrics.completionRate} ... />
}
```

This ensures metrics always reflect current data without context re-renders.

## formatters.js

String formatting utilities:

```ts
import { formatCurrency, formatDate, formatTime } from '@/utils/formatters';

formatCurrency(1234.56); // always BRL; punctuation follows the language: "R$ 1.234,56" (pt-BR) · "R$1,234.56" (en-US)
formatDate(new Date()); // "19/05/2026" (pt-BR) · "5/19/2026" (en-US) — follows the active language
formatDateTime(new Date()); // date + time, also language-aware
```

`formatDate`/`formatDateTime` default to `getCurrentLanguage()`. In components, pass `language` from `useTranslation()` (`formatDate(d, language)`) so the text re-renders when the user switches language.

Used everywhere dates/currency/times are displayed.

## Adding a New Utility

1. If it computes **metrics or dashboard stats** → `dashboardMetrics.ts`
2. If it computes **financial math or groupings** → `financialUtils.ts`
3. If it **formats display values** → `formatters.js`
4. If it's a **generic helper** → consider `src/lib/utils.ts`
