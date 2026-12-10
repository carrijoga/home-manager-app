import type { ErrorDictionary, SupportedLanguage } from '../types';
import { enUS } from './en-US';
import { esES } from './es-ES';
import { ptBR } from './pt-BR';

const DICTIONARIES: Record<SupportedLanguage, ErrorDictionary> = {
  'pt-BR': ptBR,
  'en-US': enUS,
  'es-ES': esES,
};

const DEFAULT_ERROR_MESSAGES: Record<SupportedLanguage, string> = {
  'pt-BR': 'Ocorreu um erro inesperado. Tente novamente mais tarde.',
  'en-US': 'An unexpected error occurred. Please try again later.',
  'es-ES': 'Ocurrió un error inesperado. Por favor, inténtelo de nuevo más tarde.',
};

const RATE_LIMIT_MESSAGES: Record<SupportedLanguage, string> = {
  'pt-BR': 'Muitas tentativas. Aguarde alguns segundos e tente novamente.',
  'en-US': 'Too many attempts. Please wait a few seconds and try again.',
  'es-ES': 'Demasiados intentos. Espere unos segundos e inténtelo de nuevo.',
};

/**
 * Retorna a mensagem traduzida correspondente ao código estável fornecido.
 * Se o código não existir no idioma requisitado, tenta fallback para 'pt-BR'.
 * Se ainda assim não for encontrado, retorna undefined.
 */
export function getErrorMessageByCode(
  code: string,
  language: SupportedLanguage = 'pt-BR'
): string | undefined {
  if (typeof code !== 'string' || !code) return undefined;

  const targetDict = DICTIONARIES[language] ?? DICTIONARIES['pt-BR'];
  const own = lookupOwnMessage(targetDict, code);
  if (own !== undefined) return own;

  // Fallback para pt-BR caso o idioma atual não tenha o código
  if (language !== 'pt-BR') {
    return lookupOwnMessage(DICTIONARIES['pt-BR'], code);
  }

  return undefined;
}

/**
 * Só propriedades próprias com valor string: códigos vindos de fora (ex.: `?authError=`) como
 * `__proto__`, `toString` ou `constructor` não podem devolver membros do protótipo.
 * (Equivalente a `Object.hasOwn`, que não está na lib ES2020 do tsconfig.)
 */
function lookupOwnMessage(dict: ErrorDictionary | undefined, code: string): string | undefined {
  if (!dict || !Object.prototype.hasOwnProperty.call(dict, code)) return undefined;
  const value = (dict as Record<string, unknown>)[code];
  return typeof value === 'string' && value ? value : undefined;
}

/**
 * Retorna uma mensagem genérica padrão de erro no idioma selecionado.
 */
export function getDefaultErrorMessage(language: SupportedLanguage = 'pt-BR'): string {
  return DEFAULT_ERROR_MESSAGES[language] ?? DEFAULT_ERROR_MESSAGES['pt-BR'];
}

/**
 * Retorna a mensagem de rate limit (HTTP 429) no idioma selecionado.
 */
export function getRateLimitMessage(language: SupportedLanguage = 'pt-BR'): string {
  return RATE_LIMIT_MESSAGES[language] ?? RATE_LIMIT_MESSAGES['pt-BR'];
}

export { enUS, esES, ptBR };
