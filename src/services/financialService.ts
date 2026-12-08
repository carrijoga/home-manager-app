/**
 * Serviço para gerenciar transações financeiras.
 * Em modo API usa os endpoints reais: POST /create, POST /list, GET /get-by-id.
 * Em modo mock usa dados locais de `mocks/data.ts`.
 */

import { findCategory, matchesCategoryFilter, toCategorySummary } from '@/lib/categories';
import type { CategorySummaryResponse } from '@/schemas/category';
import { ApiPaymentMethod, PaymentStatus, TransactionType } from '@/schemas/enums';
import type {
  AddPaymentRequest,
  CreateTransactionRequest,
  DeleteTransactionRequest,
  FinancialTransactionDashboardResponse,
  FinancialTransactionFilter,
  FinancialTransactionListResponse,
  FinancialTransactionResponse,
  RemovePaymentRequest,
  UpdateTransactionRequest,
} from '@/schemas/financial';
import {
  FinancialTransactionDashboardResponseSchema,
  FinancialTransactionListResponseSchema,
  FinancialTransactionResponseSchema,
} from '@/schemas/financial';
import * as categoryService from '@/services/categoryService';

import { mockExpenses, mockTransactions } from '../mocks/data';
import { DATA_MODE } from './api/config';
import { ENDPOINTS } from './api/endpoints';
import { httpClient } from './api/httpClient';

/**
 * Mock: resolve o sumário a partir da árvore viva do categoryService (inclui
 * categorias criadas na sessão pelo CategoryPicker).
 */
async function resolveMockCategory(categoryId: string): Promise<CategorySummaryResponse | null> {
  const tree = await categoryService.listCategories(undefined);
  return toCategorySummary(tree, categoryId);
}

// Tipo do mock — mantido para os stubs legados addExpense/deleteExpense
type MockExpense = (typeof mockExpenses)[number];

function safeParse<T>(
  schema: {
    safeParse: (v: unknown) => { success: boolean; data?: T; error?: { flatten: () => unknown } };
  },
  raw: unknown,
  name: string
): T {
  const result = schema.safeParse(raw);
  if (!result.success) {
    if (import.meta.env.DEV) {
      console.warn(`[financialService] ${name}: schema inesperado`, result.error?.flatten());
    }
    return raw as T;
  }
  return result.data!;
}

// ── Mock store (mutável para simular mutações em modo mock) ──────────────────

let mockStore: FinancialTransactionResponse[] = mockTransactions.map((t) => ({
  ...t,
  payments: [...t.payments],
}));

const delay = <T>(value: T, ms = 100): Promise<T> =>
  new Promise((resolve) => setTimeout(() => resolve(value), ms));

/**
 * Quanto do valor do lançamento já foi quitado — espelha FinancialTransaction.RecalculatePaymentStatus da API.
 * `amount` é o valor efetivamente pago; desconto quita sem dinheiro sair, juros são pagos sem quitar o valor.
 */
function getPaidSum(t: FinancialTransactionResponse): number {
  return t.payments.reduce(
    (sum, p) => sum + Number(p.amount ?? 0) + Number(p.discount ?? 0) - Number(p.interest ?? 0),
    0
  );
}

/** Data local em YYYY-MM-DD — evita off-by-one perto da meia-noite em UTC-3. */
function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function computePaymentStatus(t: FinancialTransactionResponse): number {
  const paidSum = getPaidSum(t);
  if (paidSum === 0) return PaymentStatus.Open;
  if (paidSum < Number(t.value)) return PaymentStatus.PartiallyPaid;
  return PaymentStatus.Paid;
}

function recomputeStatus(t: FinancialTransactionResponse): FinancialTransactionResponse {
  const paymentStatus = computePaymentStatus(t);
  const due = t.dueDate ? String(t.dueDate).slice(0, 10) : null;
  const isOverdue = paymentStatus !== PaymentStatus.Paid && due !== null && due < localToday();
  return { ...t, paymentStatus, isOverdue };
}

/** Deriva a origem do Payment a partir do método — espelha a regra do backend (ADR 0001). */
function deriveSourceType(method: number): number {
  return method === ApiPaymentMethod.Debit || method === ApiPaymentMethod.Credit
    ? 1 // CreditCard
    : 0; // BankAccount
}

function applyMockFilter(
  items: FinancialTransactionResponse[],
  filter?: FinancialTransactionFilter
): FinancialTransactionResponse[] {
  if (!filter) return items;
  if (
    import.meta.env.DEV &&
    (filter.ids?.length ||
      filter.minValue != null ||
      filter.maxValue != null ||
      filter.responsibleUserIds?.length ||
      filter.origins?.length ||
      filter.sourceIds?.length)
  ) {
    console.warn(
      '[financialService] applyMockFilter: ids/min-maxValue/responsibleUserIds/origins/sourceIds não implementados em modo mock'
    );
  }
  return items.filter((t) => {
    if (filter.types?.length && !filter.types.includes(t.transactionType)) return false;
    if (
      filter.description &&
      !t.description.toLowerCase().includes(filter.description.toLowerCase())
    )
      return false;
    // Regra do backend: id de principal casa a principal e as suas subs.
    if (
      filter.categoryIds?.length &&
      !filter.categoryIds.some((id) => matchesCategoryFilter(t.category, id))
    )
      return false;
    if (filter.paymentStatuses?.length && !filter.paymentStatuses.includes(t.paymentStatus))
      return false;
    if (filter.isOverdue != null && t.isOverdue !== filter.isOverdue) return false;
    const txDate = String(t.transactionDate).slice(0, 10);
    if (filter.minTransactionDate && txDate < filter.minTransactionDate) return false;
    if (filter.maxTransactionDate && txDate > filter.maxTransactionDate) return false;
    const due = t.dueDate ? String(t.dueDate).slice(0, 10) : null;
    if (filter.minDueDate && (!due || due < filter.minDueDate)) return false;
    if (filter.maxDueDate && (!due || due > filter.maxDueDate)) return false;
    return true;
  });
}

// ── Queries ───────────────────────────────────────────────────────────────────

/**
 * Lista transações com filtro, paginadas (padrão da API: página 1, 10 itens; máximo 1000).
 * Itens do mais recente para o mais antigo; `totalCount` é o total do filtro.
 */
export async function listTransactions(
  filter?: FinancialTransactionFilter,
  nestId?: string
): Promise<FinancialTransactionListResponse> {
  if (DATA_MODE === 'mock') {
    const filtered = applyMockFilter(mockStore, filter).sort((a, b) =>
      String(b.transactionDate).localeCompare(String(a.transactionDate))
    );
    const page = filter?.page ?? 1;
    const pageSize = filter?.pageSize ?? 10;
    return delay({
      items: filtered.slice((page - 1) * pageSize, page * pageSize),
      page,
      pageSize,
      totalCount: filtered.length,
    });
  }

  const raw = await httpClient.post<unknown>(ENDPOINTS.financial.list, filter ?? {}, { nestId });
  return safeParse(FinancialTransactionListResponseSchema, raw, 'listTransactions');
}

/** Maior `pageSize` aceito pela API em /list. */
export const MAX_TRANSACTION_PAGE_SIZE = 1000;

/**
 * Busca todas as páginas do filtro (de `MAX_TRANSACTION_PAGE_SIZE` em `MAX_TRANSACTION_PAGE_SIZE`)
 * até alcançar `totalCount`. Use quando a tela precisa do conjunto inteiro, como os totais do mês.
 * `page` e `pageSize` do filtro são ignorados.
 */
export async function listAllTransactions(
  filter?: Omit<FinancialTransactionFilter, 'page' | 'pageSize'>,
  nestId?: string
): Promise<FinancialTransactionResponse[]> {
  const items: FinancialTransactionResponse[] = [];
  for (let page = 1; ; page++) {
    const result = await listTransactions(
      { ...filter, page, pageSize: MAX_TRANSACTION_PAGE_SIZE },
      nestId
    );
    items.push(...result.items);
    // Para também em página vazia: evita laço infinito se o total mudar durante a busca.
    if (result.items.length === 0 || items.length >= result.totalCount) return items;
  }
}

export async function getTransactionById(
  id: string,
  nestId?: string
): Promise<FinancialTransactionResponse> {
  if (DATA_MODE === 'mock') {
    const found = mockStore.find((t) => t.financialTransactionId === id);
    if (!found) throw new Error(`Transação ${id} não encontrada`);
    // Cópia: nunca devolver referência viva do store
    return delay({ ...found, payments: [...found.payments] });
  }

  const raw = await httpClient.get<unknown>(`${ENDPOINTS.financial.getById}?id=${id}`, nestId);
  return safeParse(FinancialTransactionResponseSchema, raw, 'getTransactionById');
}

export async function getFinancialDashboard(
  month: number,
  year: number,
  nestId?: string
): Promise<FinancialTransactionDashboardResponse> {
  if (DATA_MODE === 'mock') {
    const inMonth = mockStore.filter((t) => {
      const d = new Date(String(t.transactionDate));
      return d.getMonth() + 1 === month && d.getFullYear() === year;
    });
    const prevMonthNum = month === 1 ? 12 : month - 1;
    const prevYear = month === 1 ? year - 1 : year;
    const inPrev = mockStore.filter((t) => {
      const d = new Date(String(t.transactionDate));
      return d.getMonth() + 1 === prevMonthNum && d.getFullYear() === prevYear;
    });

    const sumIncome = (list: FinancialTransactionResponse[]) =>
      list
        .filter((t) => t.transactionType === TransactionType.Income)
        .reduce((s, t) => s + Number(t.value), 0);
    const sumExpenses = (list: FinancialTransactionResponse[]) =>
      list
        .filter((t) => t.transactionType === TransactionType.Expense)
        .reduce((s, t) => s + Number(t.value), 0);

    const curIncome = sumIncome(inMonth);
    const curExpenses = sumExpenses(inMonth);
    const prevExpenses = sumExpenses(inPrev);

    // Espelha o backend: vencidas (qualquer mês) + vencendo no mês + sem vencimento lançadas no mês.
    const today = new Date().toISOString().slice(0, 10);
    const monthKey = `${year}-${String(month).padStart(2, '0')}`;
    const isInMonth = (t: FinancialTransactionResponse) => inMonth.includes(t);

    const upcomingBills = mockStore
      .filter((t) => {
        if (t.transactionType !== TransactionType.Expense) return false;
        if (t.paymentStatus === PaymentStatus.Paid) return false;
        if (t.dueDate === null) return isInMonth(t);
        const due = String(t.dueDate).slice(0, 10);
        return due < today || due.slice(0, 7) === monthKey;
      })
      .sort((a, b) => {
        if (a.dueDate === null) return b.dueDate === null ? 0 : 1;
        if (b.dueDate === null) return -1;
        return String(a.dueDate).localeCompare(String(b.dueDate));
      })
      .map((t) => {
        const settled = (t.payments ?? []).reduce(
          (sum, p) => sum + Number(p.amount ?? 0) + Number(p.discount ?? 0) - Number(p.interest ?? 0),
          0
        );
        return {
          financialTransactionId: t.financialTransactionId,
          description: t.description,
          value: Number(t.value),
          remainingValue: Math.max(0, Number(t.value) - settled),
          dueDate: t.dueDate,
          isOverdue: t.dueDate !== null && String(t.dueDate).slice(0, 10) < today,
        };
      });

    // Espelha o backend: gastos somados pela categoria PRINCIPAL, com ícone/cor dela.
    const tree = await categoryService.listCategories(undefined);
    const categoryTotals = new Map<
      string,
      {
        categoryId: string;
        categoryName: string;
        categoryIcon: string;
        categoryColor: string;
        totalAmount: number;
      }
    >();
    inMonth
      .filter((t) => t.transactionType === TransactionType.Expense)
      .forEach((t) => {
        const summary = t.category;
        if (!summary) return;
        const rootId = summary.parentCategoryId ?? summary.categoryId;
        const root = findCategory(tree, rootId)?.category;
        const current = categoryTotals.get(rootId) ?? {
          categoryId: rootId,
          categoryName: root?.name ?? summary.parentName ?? summary.name,
          categoryIcon: root?.icon ?? summary.icon,
          categoryColor: root?.color ?? summary.color,
          totalAmount: 0,
        };
        current.totalAmount += Number(t.value);
        categoryTotals.set(rootId, current);
      });
    const expensesByCategory = [...categoryTotals.values()].sort(
      (a, b) => b.totalAmount - a.totalAmount
    );

    const balanceVariationPercent =
      prevExpenses > 0 ? Math.round(((curExpenses - prevExpenses) / prevExpenses) * 100) : 0;

    return delay({
      currentMonth: {
        totalIncome: curIncome,
        totalExpenses: curExpenses,
        balance: curIncome - curExpenses,
      },
      previousMonth: {
        totalIncome: sumIncome(inPrev),
        totalExpenses: prevExpenses,
        balance: sumIncome(inPrev) - prevExpenses,
      },
      balanceVariationPercent,
      upcomingBills,
      expensesByCategory,
    });
  }

  const path = `${ENDPOINTS.financial.dashboard}?month=${month}&year=${year}`;
  const raw = await httpClient.get<unknown>(path, nestId);
  return safeParse(FinancialTransactionDashboardResponseSchema, raw, 'getFinancialDashboard');
}

// ── Mutations ─────────────────────────────────────────────────────────────────

export async function createTransaction(
  payload: CreateTransactionRequest,
  nestId?: string
): Promise<FinancialTransactionResponse> {
  if (DATA_MODE === 'mock') {
    const category = await resolveMockCategory(payload.categoryId);
    const created = recomputeStatus({
      financialTransactionId: crypto.randomUUID(),
      nestId: nestId ?? 'nest-mock-0001',
      transactionType: payload.type,
      description: payload.description,
      value: Number(payload.amount),
      transactionDate: payload.transactionDate,
      dueDate: payload.dueDate ?? null,
      responsibleUserId: payload.responsibleUserId,
      responsibleUserName: 'João (Você)',
      category,
      origin: 0,
      originName: 'Financeiro',
      observation: null,
      // Income: sourceId vem do form (obrigatório, validado lá). Expense: sempre null.
      sourceId: payload.type === TransactionType.Income ? (payload.sourceId ?? null) : null,
      payments: [],
      paymentStatus: PaymentStatus.Open,
      isOverdue: false,
      shoppingListId: null,
    });
    mockStore = [created, ...mockStore];
    return delay(created);
  }

  const raw = await httpClient.post<unknown>(ENDPOINTS.financial.create, payload, { nestId });
  return safeParse(FinancialTransactionResponseSchema, raw, 'createTransaction');
}

// Bloqueado pelo back-end se a transação já tiver pagamentos vinculados (400).
export async function updateTransaction(
  payload: UpdateTransactionRequest,
  nestId?: string
): Promise<void> {
  if (DATA_MODE === 'mock') {
    const resolved = await resolveMockCategory(payload.categoryId);
    const idx = mockStore.findIndex(
      (t) => t.financialTransactionId === payload.financialTransactionId
    );
    if (idx === -1) throw new Error('Transação não encontrada');
    const category = resolved ?? mockStore[idx].category;
    const updated = recomputeStatus({
      ...mockStore[idx],
      transactionType: payload.type,
      description: payload.description,
      value: Number(payload.amount),
      transactionDate: payload.transactionDate,
      dueDate: payload.dueDate ?? null,
      category,
      responsibleUserId: payload.responsibleUserId,
      sourceId:
        payload.type === TransactionType.Income
          ? (payload.sourceId ?? mockStore[idx].sourceId)
          : null,
      observation: payload.observation ?? mockStore[idx].observation,
    });
    mockStore = mockStore.map((t, i) => (i === idx ? updated : t));
    await delay(undefined);
    return;
  }

  await httpClient.put<unknown>(
    ENDPOINTS.financial.update(payload.financialTransactionId),
    payload,
    nestId
  );
}

export async function deleteTransaction(
  payload: DeleteTransactionRequest,
  nestId?: string
): Promise<void> {
  if (DATA_MODE === 'mock') {
    mockStore = mockStore.filter(
      (t) => t.financialTransactionId !== payload.financialTransactionId
    );
    return delay(undefined);
  }

  await httpClient.del<unknown>(ENDPOINTS.financial.delete(payload.financialTransactionId), nestId);
}

export async function addPayment(
  payload: AddPaymentRequest,
  nestId?: string
): Promise<FinancialTransactionResponse> {
  if (DATA_MODE === 'mock') {
    const idx = mockStore.findIndex((t) => t.financialTransactionId === payload.transactionId);
    if (idx === -1) throw new Error('Transação não encontrada');
    const tx = mockStore[idx];
    const payment = {
      financialTransactionPaymentId: crypto.randomUUID(),
      financialTransactionId: tx.financialTransactionId,
      nestId: tx.nestId,
      amount: Number(payload.amount),
      discount: Number(payload.discount ?? 0),
      interest: Number(payload.interest ?? 0),
      method: payload.method,
      methodName: null,
      paymentDate: payload.paymentDate,
      paidByUserId: payload.paidByUserId,
      paidByUserFullName: 'João (Você)',
      observation: payload.observation ?? null,
      sourceType: deriveSourceType(payload.method),
      sourceId: payload.sourceId,
    };
    const updated = recomputeStatus({ ...tx, payments: [...tx.payments, payment] });
    mockStore = mockStore.map((t, i) => (i === idx ? updated : t));
    return delay(updated);
  }

  const raw = await httpClient.post<unknown>(ENDPOINTS.financial.addPayment, payload, { nestId });
  return safeParse(FinancialTransactionResponseSchema, raw, 'addPayment');
}

export async function removePayment(
  payload: RemovePaymentRequest,
  nestId?: string
): Promise<FinancialTransactionResponse> {
  if (DATA_MODE === 'mock') {
    const idx = mockStore.findIndex(
      (t) => t.financialTransactionId === payload.financialTransactionId
    );
    if (idx === -1) throw new Error('Transação não encontrada');
    const tx = mockStore[idx];
    const updated = recomputeStatus({
      ...tx,
      payments: tx.payments.filter((p) => p.financialTransactionPaymentId !== payload.paymentId),
    });
    mockStore = mockStore.map((t, i) => (i === idx ? updated : t));
    return delay(updated);
  }

  const raw = await httpClient.post<unknown>(ENDPOINTS.financial.removePayment, payload, {
    nestId,
  });
  return safeParse(FinancialTransactionResponseSchema, raw, 'removePayment');
}

// ── Helpers locais (não dependem de API) ──────────────────────────────────────

export function calculateExpenseStats(expenses: { value: number; category?: string }[]) {
  const total = expenses.reduce((sum, e) => sum + (e.value ?? 0), 0);

  const byCategory = expenses.reduce<Record<string, number>>((acc, e) => {
    const cat = e.category ?? 'Outro';
    acc[cat] = (acc[cat] ?? 0) + (e.value ?? 0);
    return acc;
  }, {});

  return {
    total,
    average: expenses.length > 0 ? total / expenses.length : 0,
    byCategory,
    count: expenses.length,
    categories: Object.keys(byCategory).length,
  };
}

// ── Alias legado (para compatibilidade com componentes existentes) ─────────────

/** @deprecated Use `listTransactions` — mantido para o AppContext/Dashboard (shape antigo). */
export async function getAllExpenses() {
  if (DATA_MODE === 'mock') {
    return delay(mockExpenses);
  }
  return listTransactions();
}

/** @deprecated Use `createTransaction` */
export async function addExpense(
  expense: Partial<CreateTransactionRequest> & { description: string; value?: number }
) {
  if (DATA_MODE === 'mock') {
    const mock: MockExpense = {
      id: crypto.randomUUID(),
      description: expense.description,
      value: expense.value ?? 0,
      date: new Date().toISOString().split('T')[0],
      category: 'Geral',
    };
    return new Promise<MockExpense>((resolve) => setTimeout(() => resolve(mock), 100));
  }
  throw new Error('[financialService] Use createTransaction em modo API.');
}

/** @deprecated */
export async function deleteExpense(_id: string): Promise<void> {
  if (DATA_MODE === 'mock') {
    return new Promise((resolve) => setTimeout(() => resolve(), 100));
  }
  throw new Error('[financialService] deleteExpense não disponível em modo API.');
}
