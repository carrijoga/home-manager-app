/**
 * @fileoverview Funções utilitárias para formatação
 */

import { getCurrentLanguage } from '@/i18n/language';
import type { SupportedLanguage } from '@/i18n/types';

/**
 * Formata uma data no padrão do idioma ativo
 * (pt-BR: 31/12/2026 · en-US: 12/31/2026 · es-ES: 31/12/2026)
 * @param date - Data a ser formatada
 * @param language - Idioma; padrão: idioma ativo do usuário. Em componentes, passe o
 *   `language` de `useTranslation()` para re-renderizar quando o idioma mudar.
 * @returns Data formatada
 */
export function formatDate(
  date: string | Date,
  language: SupportedLanguage = getCurrentLanguage()
): string {
  const dateObj = typeof date === 'string' ? new Date(date) : date;
  return dateObj.toLocaleDateString(language);
}

// Um Intl.NumberFormat por idioma: criar um a cada chamada é caro em listas grandes
const currencyFormatters = new Map<SupportedLanguage, Intl.NumberFormat>();

/**
 * Formata um valor monetário em reais (BRL) com a pontuação do idioma ativo.
 * A moeda é sempre BRL — só separadores e posição do símbolo mudam.
 * (pt-BR: "R$ 1.234,56" · en-US: "R$1,234.56" · es-ES: "1234,56 R$")
 * @param value - Valor a ser formatado
 * @param language - Idioma; padrão: idioma ativo do usuário
 * @returns Valor formatado
 */
export function formatCurrency(
  value: number,
  language: SupportedLanguage = getCurrentLanguage()
): string {
  let formatter = currencyFormatters.get(language);
  if (!formatter) {
    // narrowSymbol: sem ele, es-ES exibe "BRL" em vez de "R$"
    formatter = new Intl.NumberFormat(language, {
      style: 'currency',
      currency: 'BRL',
      currencyDisplay: 'narrowSymbol',
    });
    currencyFormatters.set(language, formatter);
  }
  return formatter.format(value);
}

/**
 * Gera um ID único baseado no timestamp
 * @returns ID único
 */
export function generateId(): number {
  return Date.now();
}

/**
 * Formata uma data/hora completa no padrão do idioma ativo
 * @param date - Data a ser formatada
 * @param language - Idioma; padrão: idioma ativo do usuário
 * @returns Data e hora formatadas
 */
export function formatDateTime(
  date: string | Date,
  language: SupportedLanguage = getCurrentLanguage()
): string {
  const dateObj = typeof date === 'string' ? new Date(date) : date;
  return dateObj.toLocaleString(language);
}

/**
 * Obtém a data atual no formato ISO (YYYY-MM-DD)
 * @returns Data atual em formato ISO
 */
export function getCurrentDateISO(): string {
  return new Date().toISOString().split('T')[0];
}

/**
 * Obtém o nome do mês atual no idioma ativo
 * @returns Nome do mês e ano (ex: "Outubro 2025" · "October 2025")
 */
export function getCurrentMonthName(): string {
  const now = new Date();
  const month = now.toLocaleDateString(getCurrentLanguage(), { month: 'long' });
  const year = now.getFullYear();
  return `${month.charAt(0).toUpperCase() + month.slice(1)} ${year}`;
}

/**
 * Verifica se uma data está no passado
 * @param date - Data a verificar
 * @returns True se a data está no passado
 */
export function isPastDate(date: string | Date): boolean {
  const dateObj = typeof date === 'string' ? new Date(date) : date;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return dateObj < today;
}

/**
 * Calcula a diferença em dias entre duas datas
 * @param date1 - Primeira data
 * @param date2 - Segunda data
 * @returns Diferença em dias
 */
export function daysDifference(date1: string | Date, date2: string | Date): number {
  const d1 = typeof date1 === 'string' ? new Date(date1) : date1;
  const d2 = typeof date2 === 'string' ? new Date(date2) : date2;
  const diffTime = Math.abs(d2.getTime() - d1.getTime());
  return Math.ceil(diffTime / (1000 * 60 * 60 * 24));
}

export default {
  formatDate,
  formatCurrency,
  generateId,
  formatDateTime,
  getCurrentDateISO,
  getCurrentMonthName,
  isPastDate,
  daysDifference,
};
