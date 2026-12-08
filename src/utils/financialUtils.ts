import { getCurrentLanguage } from '@/i18n/language';
import { translateUiKey } from '@/i18n/locales';
import { PaymentStatus, TransactionType } from '@/schemas/enums';
import type { FinancialTransactionResponse } from '@/schemas/financial';

export type TransactionStatus = 'open' | 'partiallyPaid' | 'paid';

/**
 * Soma apenas Amount (sem interest/discount) — usado para exibição (% pago, saldo restante).
 * Não confundir com a fórmula de quitação (financialService.ts getPaidSum: amount + discount - interest),
 * que decide PaymentStatus.
 */
export function getPaidAmount(t: FinancialTransactionResponse): number {
  return (t.payments ?? []).reduce((sum, p) => sum + Number(p.amount ?? 0), 0);
}

/** Mapeamento 1:1 do PaymentStatus — isOverdue é indicado separadamente (não altera este status). */
export function getTransactionStatus(t: FinancialTransactionResponse): TransactionStatus {
  if (t.paymentStatus === PaymentStatus.Paid) return 'paid';
  if (t.paymentStatus === PaymentStatus.PartiallyPaid) return 'partiallyPaid';
  return 'open';
}

/** Data LOCAL em YYYY-MM-DD (não usar toISOString — off-by-one em UTC-3). */
export function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Range [primeiro dia, último dia] do mês, em ISO date local. */
export function getMonthRange(month: Date): {
  minTransactionDate: string;
  maxTransactionDate: string;
} {
  return {
    minTransactionDate: toIsoDate(new Date(month.getFullYear(), month.getMonth(), 1)),
    maxTransactionDate: toIsoDate(new Date(month.getFullYear(), month.getMonth() + 1, 0)),
  };
}

/** "junho de 2026" → "Junho de 2026". */
export function getMonthLabel(month: Date): string {
  const label = new Intl.DateTimeFormat(getCurrentLanguage(), { month: 'long', year: 'numeric' }).format(month);
  return label.charAt(0).toUpperCase() + label.slice(1);
}

/** "Hoje · 10 jun" / "Ontem · 9 jun" / "seg · 8 jun". */
export function getDayGroupLabel(isoDateTime: string): string {
  // Interpreta só a parte de data, em horário local — consistente com a chave de agrupamento
  const date = new Date(`${isoDateTime.slice(0, 10)}T00:00:00`);
  const today = new Date();
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const dayDiff = Math.round((startOfDay(today) - startOfDay(date)) / 86_400_000);
  const dayMonth = new Intl.DateTimeFormat(getCurrentLanguage(), { day: 'numeric', month: 'short' })
    .format(date)
    .replace('.', '');
  const lang = getCurrentLanguage();
  if (dayDiff === 0) return `${translateUiKey('common.today', lang)} · ${dayMonth}`;
  if (dayDiff === 1) return `${translateUiKey('common.yesterday', lang)} · ${dayMonth}`;
  const weekday = new Intl.DateTimeFormat(getCurrentLanguage(), { weekday: 'short' })
    .format(date)
    .replace('.', '');
  return `${weekday} · ${dayMonth}`;
}

export interface DayGroup {
  key: string;
  label: string;
  items: FinancialTransactionResponse[];
}

/** Agrupa por dia (assume lista já ordenada por data desc). */
export function groupTransactionsByDay(items: FinancialTransactionResponse[]): DayGroup[] {
  const groups: DayGroup[] = [];
  for (const t of items) {
    const key = String(t.transactionDate).slice(0, 10);
    const last = groups[groups.length - 1];
    if (last && last.key === key) {
      last.items.push(t);
    } else {
      groups.push({ key, label: getDayGroupLabel(String(t.transactionDate)), items: [t] });
    }
  }
  return groups;
}

/** "venceu há 3 dias" / "vence hoje" / "vence em 5 dias". */
export function getDueLabel(isoDateTime: string): string {
  // Interpreta só a parte de data, em horário local — consistente com a chave de agrupamento
  const due = new Date(`${isoDateTime.slice(0, 10)}T00:00:00`);
  const today = new Date();
  const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.round((startOfDay(due) - startOfDay(today)) / 86_400_000);
  if (diff === 0) return 'vence hoje';
  if (diff < 0) return `venceu há ${-diff} dia${diff === -1 ? '' : 's'}`;
  return `vence em ${diff} dia${diff === 1 ? '' : 's'}`;
}

/**
 * Retorna o valor efetivamente liquidado/pago de uma transação.
 */
export function getEffectiveAmount(t: FinancialTransactionResponse): number {
  if (t.transactionType === TransactionType.Income) {
    return Number(t.value) || 0;
  }
  if (t.paymentStatus === PaymentStatus.Paid) {
    return Math.max(getPaidAmount(t), Number(t.value) || 0);
  }
  return getPaidAmount(t);
}

/**
 * Calcula os totais (receitas, despesas e saldo líquido) de um grupo de transações.
 */
export function calculateTransactionsTotals(items: FinancialTransactionResponse[]): {
  income: number;
  expense: number;
  balance: number;
} {
  let income = 0;
  let expense = 0;
  for (const t of items) {
    const val = Number(t.value) || 0;
    if (t.transactionType === TransactionType.Income) {
      income += val;
    } else if (t.transactionType === TransactionType.Expense) {
      expense += val;
    }
  }
  return {
    income,
    expense,
    balance: income - expense,
  };
}

/**
 * Contadores rápidos para pílulas de filtros da V2.
 */
export function calculateFilterCounts(items: FinancialTransactionResponse[]): {
  total: number;
  expense: number;
  income: number;
  transfer: number;
  unpaid: number;
  overdue: number;
} {
  let expense = 0;
  let income = 0;
  let transfer = 0;
  let unpaid = 0;
  let overdue = 0;

  for (const t of items) {
    if (t.transactionType === TransactionType.Income) {
      income += 1;
    } else if (t.transactionType === TransactionType.Expense) {
      expense += 1;
    } else if (t.transactionType === TransactionType.Transfer || t.transactionType === 3) {
      transfer += 1;
    }
    if (t.transactionType === TransactionType.Expense && t.paymentStatus !== PaymentStatus.Paid) {
      unpaid += 1;
    }
    if (t.transactionType === TransactionType.Expense && t.isOverdue) {
      overdue += 1;
    }
  }

  return {
    total: items.length,
    expense,
    income,
    transfer,
    unpaid,
    overdue,
  };
}

