import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowDownRight,
  ArrowLeftRight,
  ArrowUpRight,
  MoreHorizontal,
  Pencil,
  RotateCcw,
  ShoppingCart,
  Trash2,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui';
import type { CheckIconHandle } from '@/components/ui/animated-icons/check';
import { CheckIcon } from '@/components/ui/animated-icons/check';
import { usePrefersReducedMotion } from '@/hooks/usePrefersReducedMotion';
import { getCurrentLanguage } from '@/i18n/language';
import { formatCategorySummary } from '@/lib/categories';
import { PaymentStatus, TransactionType } from '@/schemas/enums';
import type { FinancialTransactionResponse } from '@/schemas/financial';
import { formatCurrency } from '@/utils/dashboardMetrics';
import {
  getDueLabel,
  getPaidAmount,
  getTransactionStatus,
  type TransactionStatus,
} from '@/utils/financialUtils';

/** Formata só a parte de data em horário local — evita off-by-one com sufixo Z/offset. */
function formatLocalDate(iso: string): string {
  return new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString(getCurrentLanguage());
}

interface TransactionRowProps {
  transaction: FinancialTransactionResponse;
  onPay: (t: FinancialTransactionResponse) => void;
  onEdit: (t: FinancialTransactionResponse) => void;
  onDelete: (t: FinancialTransactionResponse) => void;
  onRemovePayment: (t: FinancialTransactionResponse, paymentId: string) => void;
  sourceNameById: Map<string, string>;
}

function StatusBadge({
  status,
  paidRatio,
  isIncome,
  isTransfer,
}: {
  status: TransactionStatus;
  paidRatio: number;
  isIncome: boolean;
  isTransfer?: boolean;
}) {
  if (isTransfer) {
    return (
      <span className="font-ui rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-bold tracking-[0.4px] text-primary">
        TRANSFERÊNCIA
      </span>
    );
  }
  const styles: Record<TransactionStatus, { label: string; className: string }> = {
    paid: { label: isIncome ? 'RECEBIDO' : 'PAGA', className: 'bg-chart-2/15 text-chart-2' },
    open: { label: 'EM ABERTO', className: 'bg-muted text-muted-foreground' },
    partiallyPaid: {
      label: `PARCIAL · ${Math.round(paidRatio * 100)}%`,
      className: 'bg-honey-400/20 text-honey-700 dark:text-honey-400',
    },
  };
  const s = styles[status];
  return (
    <span
      className={`font-ui rounded-full px-2 py-0.5 text-[10px] font-bold tracking-[0.4px] ${s.className}`}
    >
      {s.label}
    </span>
  );
}

/** Linha de transação: ícone, descrição, status, valor; expande para detalhes/pagamentos. */
export function TransactionRow({
  transaction: t,
  onPay,
  onEdit,
  onDelete,
  onRemovePayment,
  sourceNameById,
}: TransactionRowProps) {
  const navigate = useNavigate();
  const [expanded, setExpanded] = useState(false);
  const prefersReducedMotion = usePrefersReducedMotion();
  const payIconRef = useRef<CheckIconHandle>(null);

  const isIncome = t.transactionType === TransactionType.Income;
  const isTransfer = t.transactionType === TransactionType.Transfer || t.transactionType === 3;
  const isAdjustment =
    !isTransfer &&
    (t.transactionType === TransactionType.Adjustment ||
      t.transactionType === 2 ||
      !t.category);
  const categoryLabel =
    formatCategorySummary(t.category) ?? (isTransfer || isAdjustment ? null : 'Sem categoria');
  const status = getTransactionStatus(t);
  const paidRatio = Number(t.value) > 0 ? getPaidAmount(t) / Number(t.value) : 0;
  const canPay = !isIncome && !isAdjustment && !isTransfer && t.paymentStatus !== PaymentStatus.Paid;
  // Backend bloqueia edição e exclusão de transferência ou com pagamentos vinculados / ajuste.
  const canEdit = !isAdjustment && !isTransfer && (t.payments ?? []).length === 0;
  const canDelete = !isTransfer;
  const hasActions = canEdit || canDelete;

  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-card">
      <div
        role="button"
        tabIndex={0}
        aria-expanded={expanded}
        onClick={() => setExpanded((e) => !e)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setExpanded((v) => !v);
          }
        }}
        className="group duration-[length:var(--dur-base)] flex cursor-pointer items-center gap-3 p-3.5 outline-none transition-colors hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring"
      >
        <div
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
          style={{
            background: isTransfer
              ? 'color-mix(in srgb, var(--primary) 12%, transparent)'
              : isIncome
                ? 'color-mix(in srgb, var(--chart-2) 15%, transparent)'
                : 'color-mix(in srgb, var(--destructive) 10%, transparent)',
            color: isTransfer
              ? 'var(--primary)'
              : isIncome
                ? 'var(--chart-2)'
                : 'var(--destructive)',
          }}
        >
          {isTransfer ? (
            <ArrowLeftRight size={17} strokeWidth={1.8} />
          ) : isIncome ? (
            <ArrowUpRight size={17} strokeWidth={1.8} />
          ) : (
            <ArrowDownRight size={17} strokeWidth={1.8} />
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <p className="font-ui truncate text-sm font-semibold text-foreground">{t.description}</p>
            {t.shoppingListId && (
              <span className="font-ui inline-flex shrink-0 items-center gap-1 rounded-md bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                <ShoppingCart size={10} /> Lista de compras
              </span>
            )}
          </div>
          <p className="font-ui truncate text-xs text-muted-foreground">
            {categoryLabel ? `${categoryLabel} · ` : ''}
            {t.responsibleUserName || 'Sistema'}
            {t.paymentStatus !== PaymentStatus.Paid && t.dueDate && (
              <span className={t.isOverdue ? 'font-semibold text-destructive' : undefined}>
                {' '}
                · {getDueLabel(String(t.dueDate))}
              </span>
            )}
          </p>
        </div>

        <div className="flex shrink-0 flex-col items-end gap-1">
          <span
            className="font-ui text-sm font-bold"
            style={{
              color: isTransfer
                ? 'var(--foreground)'
                : isIncome
                  ? 'var(--chart-2)'
                  : 'var(--destructive)',
            }}
          >
            {isTransfer ? '' : isIncome ? '+ ' : '− '}
            {formatCurrency(Number(t.value))}
          </span>
          <div className="flex items-center gap-1.5">
            <StatusBadge
              status={status}
              paidRatio={paidRatio}
              isIncome={isIncome}
              isTransfer={isTransfer}
            />
          </div>
        </div>

        {/* Grupo de Ações (Baixa Rápida + Menu de Opções) */}
        {(hasActions || canPay) && (
          <div className="ml-1 flex shrink-0 items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
            {canPay && (
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      aria-label="Registrar pagamento"
                      onClick={() => onPay(t)}
                      className="font-ui shadow-2xs flex items-center gap-1 rounded-xl border border-chart-2/30 bg-chart-2/10 px-2.5 py-1 text-xs font-bold text-chart-2 transition-all hover:bg-chart-2/20 active:scale-95"
                    >
                      <CheckIcon size={13} />
                      <span className="hidden text-[11px] sm:inline">Pagar</span>
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="top">
                    <p className="font-ui text-xs font-semibold">Registrar pagamento</p>
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            )}

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label="Mais ações"
                  className="rounded-full p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground cursor-pointer"
                >
                  <MoreHorizontal size={17} strokeWidth={1.5} />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="font-ui w-44 text-xs">
                {canPay && (
                  <DropdownMenuItem onClick={() => onPay(t)}>
                    <CheckIcon size={14} className="mr-2 text-chart-2" /> Registrar Pagamento
                  </DropdownMenuItem>
                )}
                {canEdit && (
                  <DropdownMenuItem onClick={() => onEdit(t)}>
                    <Pencil size={14} className="mr-2 text-muted-foreground" /> Editar Lançamento
                  </DropdownMenuItem>
                )}
                {canDelete && (
                  <DropdownMenuItem
                    onClick={() => onDelete(t)}
                    className="text-destructive focus:bg-destructive/10 focus:text-destructive"
                  >
                    <Trash2 size={14} className="mr-2" /> Excluir
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
      </div>

      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            initial={prefersReducedMotion ? false : { height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
            transition={{ duration: 0.25, ease: [0.25, 1, 0.5, 1] }}
          >
            <div className="font-ui flex flex-col gap-2 px-4 pb-4 pt-1 text-xs text-muted-foreground">
              <div className="flex flex-wrap gap-x-6 gap-y-1">
                <span>Data: {formatLocalDate(String(t.transactionDate))}</span>
                {t.dueDate && <span>Vencimento: {formatLocalDate(String(t.dueDate))}</span>}
                {t.originName && <span>Origem: {t.originName}</span>}
              </div>
              {t.shoppingListId && (
                <div className="flex items-center justify-between rounded-xl border border-primary/20 bg-primary/5 p-2.5">
                  <span className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                    <ShoppingCart size={13} className="text-primary" />
                    Gerado automaticamente por lista de compras
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      navigate(`/shopping?listId=${t.shoppingListId}`);
                    }}
                    className="text-xs font-semibold text-primary transition-opacity hover:opacity-80 hover:underline"
                  >
                    Ver lista →
                  </button>
                </div>
              )}
              {t.observation && <p>Obs.: {t.observation}</p>}
              {canPay && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onPay(t);
                  }}
                  onMouseEnter={() => payIconRef.current?.startAnimation()}
                  onMouseLeave={() => payIconRef.current?.stopAnimation()}
                  className="font-ui duration-[length:var(--dur-base)] flex items-center gap-1.5 self-end rounded-xl border border-chart-2/30 bg-chart-2/10 px-3 py-1.5 text-xs font-bold text-chart-2 shadow-2xs transition-all hover:bg-chart-2/20 active:scale-[0.98]"
                >
                  <CheckIcon ref={payIconRef} size={14} />
                  Registrar Pagamento
                </button>
              )}
              {t.payments.length > 0 && (
                <div className="mt-1 flex flex-col gap-1">
                  <span className="font-semibold text-foreground">Pagamentos</span>
                  {t.payments.map((p) => (
                    <div
                      key={p.financialTransactionPaymentId}
                      className="flex items-center justify-between gap-2"
                    >
                      <span>
                        {formatLocalDate(String(p.paymentDate))} · {p.methodName ?? 'Outro'}
                        {sourceNameById.get(p.sourceId) &&
                          ` · ${sourceNameById.get(p.sourceId)}`} · {p.paidByUserFullName}
                      </span>
                      <span className="flex items-center gap-2">
                        <b className="text-foreground">{formatCurrency(Number(p.amount))}</b>
                        <TooltipProvider>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <button
                                type="button"
                                onClick={() => onRemovePayment(t, p.financialTransactionPaymentId)}
                                className="duration-[length:var(--dur-base)] rounded p-0.5 text-destructive/60 transition-colors hover:text-destructive"
                                aria-label="Estornar pagamento"
                              >
                                <RotateCcw size={13} strokeWidth={1.8} />
                              </button>
                            </TooltipTrigger>
                            <TooltipContent side="left">
                              <p>Estornar</p>
                            </TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
