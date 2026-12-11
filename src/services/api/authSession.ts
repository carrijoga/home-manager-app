/**
 * Sessão de autenticação do Web — fonte única do access token.
 *
 * - O access token vive **só em memória** (este módulo). Nunca em localStorage/sessionStorage:
 *   um XSS não consegue lê-lo de um storage persistente e ele some ao fechar a aba.
 * - O refresh token é um cookie HttpOnly (`REFRESH_TOKEN`, `Path=/api/auth`) que o JavaScript não vê;
 *   a sessão é restaurada ao carregar a página chamando `POST /api/auth/refresh` (ver httpClient).
 * - `epoch` muda a cada `clearSession()`: um refresh que estava em voo quando a sessão foi limpa
 *   (logout, sessão expirada, troca de usuário) não pode gravar o token de volta.
 *
 * Contrato: ninhoapp-api/Docs/SECURITY-REMEDIATION-PLAN-AUTH.md §2–§3.
 */

import { AuthTokenResponseSchema } from '@/schemas/auth';

/** Chaves antigas (antes da Fase 4) que guardavam tokens no storage do navegador. */
export const LEGACY_TOKEN_KEYS = ['ninho_access_token', 'ninho_refresh_token'] as const;

/** O token é renovado quando falta menos que isto para vencer (SignalR e checagens de sessão). */
export const ACCESS_TOKEN_RENEW_SKEW_MS = 60_000;

const NAME_IDENTIFIER_CLAIM =
  'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/nameidentifier';

let accessToken: string | null = null;
let expiresAtMs: number | null = null;
let accessTokenSubject: string | null = null;
let epoch = 0;
let sessionExpiredNotified = false;
let sessionResetHandler: (() => void) | null = null;

export interface AuthSessionTokens {
  accessToken: string;
  /** Instante de expiração em ms desde a época; `null` quando desconhecido. */
  expiresAtMs: number | null;
  /** Claim `sub` (ou `nameid`) do JWT quando presente; `null` para tokens opacos. */
  subject?: string | null;
}

function decodeJwtPayload(token: string): Record<string, unknown> | null {
  try {
    const payload = token.split('.')[1];
    if (!payload) return null;
    const normalized = payload.replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), '=');
    const parsed = JSON.parse(atob(padded));
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function decodeJwtExpMs(token: string): number | null {
  const payload = decodeJwtPayload(token);
  return typeof payload?.exp === 'number' ? payload.exp * 1000 : null;
}

export function decodeJwtSubject(token: string): string | null {
  const payload = decodeJwtPayload(token);
  if (!payload) return null;
  for (const key of ['sub', 'nameid', NAME_IDENTIFIER_CLAIM] as const) {
    const value = payload[key];
    if (typeof value === 'string' && value.trim()) {
      return value.trim();
    }
  }
  return null;
}

/**
 * Lê `{ accessToken, accessTokenExpiresAtUtc }` de uma resposta de login/refresh.
 * Qualquer `refreshToken` no corpo (API antiga) é ignorado de propósito.
 * Sem `accessTokenExpiresAtUtc` válido, usa o `exp` do JWT; sem nenhum dos dois, `null`.
 */
export function parseAuthTokenResponse(raw: unknown): AuthSessionTokens | null {
  const parsed = AuthTokenResponseSchema.safeParse(raw);
  if (!parsed.success) return null;
  const { accessToken: token, accessTokenExpiresAtUtc } = parsed.data;
  const fromBody = accessTokenExpiresAtUtc ? Date.parse(accessTokenExpiresAtUtc) : NaN;
  return {
    accessToken: token,
    expiresAtMs: Number.isFinite(fromBody) ? fromBody : decodeJwtExpMs(token),
    subject: decodeJwtSubject(token),
  };
}

export function getAccessToken(): string | null {
  return accessToken;
}

export function getAccessTokenExpiresAt(): number | null {
  return expiresAtMs;
}

export function getAccessTokenSubject(): string | null {
  return accessTokenSubject;
}

export function getSessionEpoch(): number {
  return epoch;
}

/** Grava a sessão em memória. Se `expectedEpoch` não for o atual, a sessão foi limpa no meio: descarta. */
export function setSession(tokens: AuthSessionTokens, expectedEpoch: number = epoch): boolean {
  if (expectedEpoch !== epoch) return false;
  accessToken = tokens.accessToken;
  expiresAtMs = tokens.expiresAtMs;
  accessTokenSubject =
    tokens.subject !== undefined ? tokens.subject : decodeJwtSubject(tokens.accessToken);
  sessionExpiredNotified = false;
  return true;
}

/** Limpa o token em memória e invalida refreshes em voo. */
export function clearSession(): void {
  accessToken = null;
  expiresAtMs = null;
  accessTokenSubject = null;
  epoch++;
}

/** Há token e ele não vence nos próximos `skewMs` (expiração desconhecida conta como válida). */
export function hasUsableAccessToken(
  skewMs: number = ACCESS_TOKEN_RENEW_SKEW_MS,
  now: number = Date.now()
): boolean {
  if (!accessToken) return false;
  if (expiresAtMs === null) return true;
  return expiresAtMs - now > skewMs;
}

/** Remove tokens gravados por versões antigas do Web (localStorage e sessionStorage). */
export function removeLegacyTokens(): void {
  for (const getStorage of [() => globalThis.localStorage, () => globalThis.sessionStorage]) {
    try {
      const storage = getStorage();
      if (!storage) continue;
      LEGACY_TOKEN_KEYS.forEach((key) => storage.removeItem(key));
    } catch {
      // Storage indisponível (modo privado, sandbox): nada a remover.
    }
  }
}

export const SESSION_EXPIRED_EVENT = 'auth:session-expired';

/**
 * Registra o reset completo do cliente (`resetClientState`) sem criar dependência circular entre
 * `authSession`/`httpClient` e `clientState`.
 */
export function registerSessionResetHandler(fn: () => void): void {
  sessionResetHandler = fn;
}

/**
 * Avisa a aplicação que a sessão expirou — **uma vez** por sessão: várias requisições com 401
 * simultâneas não geram vários avisos nem um ciclo de refresh. Rearmado por `setSession`.
 * Com `expectedEpoch`, só avisa se a sessão ainda é a mesma (uma requisição do usuário anterior,
 * concluída depois de logout/troca de usuário, não derruba a sessão nova).
 */
export function notifySessionExpired(expectedEpoch?: number): void {
  if (expectedEpoch !== undefined && expectedEpoch !== epoch) return;
  if (sessionExpiredNotified) return;
  sessionExpiredNotified = true;
  clearSession();
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(SESSION_EXPIRED_EVENT));
  }
}

/**
 * Troca silenciosa de identidade detectada no refresh (ex.: outra aba autenticou outra conta e
 * substituiu o cookie HttpOnly `REFRESH_TOKEN`, mudando o `sub` do JWT retornado).
 * Zera o estado completo do cliente (caches, hubs, storage pessoal, token) e notifica a UI para
 * encerrar a sessão atual em vez de continuar silenciosamente como outro usuário.
 */
export function handleIdentitySwitch(expectedEpoch?: number): void {
  if (expectedEpoch !== undefined && expectedEpoch !== epoch) return;
  const shouldNotify = !sessionExpiredNotified;
  sessionExpiredNotified = true;
  if (sessionResetHandler) {
    sessionResetHandler();
  } else {
    clearSession();
  }
  if (shouldNotify && typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(SESSION_EXPIRED_EVENT));
  }
}
