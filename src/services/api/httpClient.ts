/**
 * Cliente HTTP unificado para todas as requisições à API.
 * Access token em memória (`./authSession`) enviado como Bearer; refresh automático (401) via cookie
 * HttpOnly + header CSRF. Nenhum token é gravado em localStorage/sessionStorage.
 */

// Vazio por padrão: as requisições ficam relativas à origem atual e são
// encaminhadas pelo proxy do dev server (ver `server.proxy` em vite.config.ts).
// Defina VITE_API_URL apenas para apontar direto a uma API externa.
const BASE_URL = (import.meta.env?.VITE_API_URL || '').replace(/\/$/, '');
const TIMEOUT_MS = 10_000;

import { getCurrentLanguage, getDefaultErrorMessage, getErrorMessageByCode, getRateLimitMessage } from '@/i18n';

import {
  ACCESS_TOKEN_RENEW_SKEW_MS,
  getAccessToken,
  getAccessTokenSubject,
  getSessionEpoch,
  handleIdentitySwitch,
  hasUsableAccessToken,
  notifySessionExpired,
  parseAuthTokenResponse,
  setSession,
} from './authSession';

// ── Erro tipado ───────────────────────────────────────────────────────────────

export class ApiError extends Error {
  status?: number;
  code?: string;
  fallbackMessage?: string;
  details?: unknown;

  constructor(
    message: string,
    status?: number,
    code?: string,
    fallbackMessage?: string,
    details?: unknown
  ) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fallbackMessage = fallbackMessage;
    this.details = details;
  }
}

// ── Sessão (access token só em memória) ──────────────────────────────────────

/** Header exigido pela API em refresh/logout (autenticados por cookie): força preflight CORS. */
export const CSRF_HEADER = 'X-Ninho-CSRF';
const CSRF_HEADERS: Record<string, string> = { [CSRF_HEADER]: '1' };

function sessionExpiredError(status = 401): ApiError {
  const expiredMsg =
    getErrorMessageByCode('Auth_InvalidOrExpiredRefreshToken', getCurrentLanguage()) ??
    'Sessão expirada. Faça login novamente.';
  return new ApiError(
    expiredMsg,
    status,
    'Auth_InvalidOrExpiredRefreshToken',
    'Refresh token is invalid or expired.'
  );
}

/**
 * Apenas rejeição autoritativa (401/403) do endpoint de refresh encerra a sessão.
 * Falhas transitórias (erro de rede, timeout, 5xx, 429) não podem deslogar o usuário.
 */
function isAuthoritativeRefreshRejection(err: unknown): boolean {
  return (
    err instanceof ApiError &&
    (err.status === 401 || err.status === 403 || err.code === 'Auth_InvalidOrExpiredRefreshToken')
  );
}

function transientRefreshError(status: number, statusText?: string): ApiError {
  const lang = getCurrentLanguage();
  const message = status === 429 ? getRateLimitMessage(lang) : getDefaultErrorMessage(lang);
  return new ApiError(message, status, undefined, statusText || undefined);
}

/** Grava a resposta de login/refresh `{ accessToken, accessTokenExpiresAtUtc }` na sessão em memória. */
export function storeAuthTokenResponse(raw: unknown, expectedEpoch?: number): boolean {
  const tokens = parseAuthTokenResponse(raw);
  if (!tokens) return false;
  return setSession(tokens, expectedEpoch);
}

// ── Refresh singleton (evita múltiplas chamadas paralelas) ────────────────────

/**
 * Um refresh em voo por **epoch** de sessão: após `clearSession()` (logout, sessão expirada, troca
 * de usuário) o refresh da sessão anterior não é reaproveitado por quem chega depois.
 */
let refreshState: { epoch: number; promise: Promise<void> } | null = null;

/**
 * `POST /api/auth/refresh` sem corpo: o refresh token vai só no cookie HttpOnly (`credentials: include`)
 * e o header `X-Ninho-CSRF: 1` é obrigatório. Nunca envia Authorization nem grava nada em storage.
 */
async function doRefresh(startEpoch: number): Promise<void> {
  const previousSubject = getAccessTokenSubject();

  const response = await fetch(`${BASE_URL}/api/auth/refresh`, {
    method: 'POST',
    credentials: 'include',
    headers: { Accept: 'application/json', ...CSRF_HEADERS },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw sessionExpiredError(response.status);
    }
    throw transientRefreshError(response.status, response.statusText);
  }

  const data = await response.json().catch(() => null);
  const parsedTokens = parseAuthTokenResponse(data);
  if (!parsedTokens) {
    throw transientRefreshError(502, 'Invalid refresh response payload.');
  }

  if (getSessionEpoch() !== startEpoch) {
    throw sessionExpiredError();
  }

  // Se outra aba trocou o cookie HttpOnly de refresh para outro usuário, nunca continua
  // silenciosamente como outra identidade: reseta todo o estado do cliente e encerra esta sessão.
  const nextSubject = parsedTokens.subject ?? null;
  if (previousSubject && nextSubject && previousSubject !== nextSubject) {
    handleIdentitySwitch(startEpoch);
    throw sessionExpiredError();
  }

  // Se a sessão foi limpa durante o refresh (logout/troca de usuário), o token novo é descartado.
  if (!setSession(parsedTokens, startEpoch)) {
    throw sessionExpiredError();
  }
}

function refreshOnce(): Promise<void> {
  const epoch = getSessionEpoch();
  if (refreshState && refreshState.epoch === epoch) return refreshState.promise;
  const state = {
    epoch,
    promise: doRefresh(epoch).finally(() => {
      if (refreshState === state) refreshState = null;
    }),
  };
  refreshState = state;
  return state.promise;
}

export interface FreshAccessTokenOptions {
  /**
   * Se o token atual em memória ainda for exatamente este valor (ex.: o servidor fechou o hub por
   * `CloseOnAuthenticationExpiration` com desvio de relógio entre cliente e servidor), força um
   * único refresh compartilhado. Se outro hub/requisição já renovou para um token diferente, o
   * token novo é devolvido direto sem segundo refresh.
   */
  rejectToken?: string | null;
}

/**
 * Token para o SignalR (`accessTokenFactory`): lê a sessão em memória e renova antes se o token
 * falta, vence em menos de 60 s ou corresponde a `rejectToken`. Cada (re)conexão chama de novo,
 * então usa sempre o token atual.
 * Falha no refresh → sessão expirada (avisada uma vez) e string vazia (a conexão falha com 401).
 * Se a sessão mudou durante a espera (logout/troca de usuário), devolve vazio: uma conexão aberta
 * para o usuário anterior nunca recebe o token do próximo.
 */
export async function getFreshAccessToken(options?: FreshAccessTokenOptions): Promise<string> {
  const startEpoch = getSessionEpoch();
  const currentToken = getAccessToken();
  const shouldRefresh =
    !hasUsableAccessToken(ACCESS_TOKEN_RENEW_SKEW_MS) ||
    (Boolean(options?.rejectToken) && currentToken === options?.rejectToken);

  if (shouldRefresh) {
    try {
      await refreshOnce();
    } catch (err) {
      if (isAuthoritativeRefreshRejection(err)) {
        notifySessionExpired(startEpoch);
      }
      return '';
    }
  }
  if (getSessionEpoch() !== startEpoch) return '';
  return getAccessToken() ?? '';
}

// ── Base request ──────────────────────────────────────────────────────────────

interface RequestOptions {
  method?: string;
  body?: BodyInit;
  headers?: Record<string, string>;
  /** Desabilita retry automático em 401 (ex: endpoints de auth) */
  skipRefresh?: boolean;
  signal?: AbortSignal;
}

function combineSignals(timeoutMs: number, callerSignal?: AbortSignal): AbortSignal {
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  if (!callerSignal) return timeoutSignal;
  if ('any' in AbortSignal && typeof (AbortSignal as unknown as { any: (signals: AbortSignal[]) => AbortSignal }).any === 'function') {
    return (AbortSignal as unknown as { any: (signals: AbortSignal[]) => AbortSignal }).any([timeoutSignal, callerSignal]);
  }
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  timeoutSignal.addEventListener('abort', onAbort, { once: true });
  callerSignal.addEventListener('abort', onAbort, { once: true });
  return controller.signal;
}

function buildHeaders(
  body: BodyInit | undefined,
  headers: Record<string, string>
): Record<string, string> {
  const baseHeaders: Record<string, string> = {
    Accept: 'application/json',
    ...headers,
  };

  const accessToken = getAccessToken();
  if (accessToken && !baseHeaders['Authorization']) {
    baseHeaders['Authorization'] = `Bearer ${accessToken}`;
  }

  if (typeof body === 'string') {
    return {
      'Content-Type': 'application/json',
      ...baseHeaders,
    };
  }

  return baseHeaders;
}

async function baseRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', body, headers = {}, skipRefresh = false, signal } = options;
  // Sessão em que a requisição nasceu (o Bearer abaixo é dela).
  const startEpoch = getSessionEpoch();
  const requestHeaders = buildHeaders(body, headers);
  const requestSignal = combineSignals(TIMEOUT_MS, signal);

  const response = await fetch(`${BASE_URL}${path}`, {
    method,
    body,
    credentials: 'include',
    headers: requestHeaders,
    signal: requestSignal,
  });

  // Tenta refresh em 401 e repete uma vez. Sem loop: a repetição não refaz o refresh, e um refresh
  // falho avisa a sessão expirada uma única vez (notifySessionExpired).
  // Tudo é condicionado ao epoch do início da requisição: se a sessão foi limpa/trocada no meio
  // (logout, troca de usuário), não há refresh, retry (que levaria o Bearer do próximo usuário) nem
  // aviso de sessão expirada — a resposta original é devolvida como erro.
  if (response.status === 401 && !skipRefresh) {
    if (getSessionEpoch() !== startEpoch) return parseResponse<T>(response);
    try {
      await refreshOnce();
    } catch (err) {
      if (isAuthoritativeRefreshRejection(err)) {
        if (getSessionEpoch() === startEpoch) notifySessionExpired(startEpoch);
        throw sessionExpiredError();
      }
      throw err;
    }
    if (getSessionEpoch() !== startEpoch) throw sessionExpiredError();

    const retryHeaders = buildHeaders(body, headers);
    const retryResponse = await fetch(`${BASE_URL}${path}`, {
      method,
      body,
      credentials: 'include',
      headers: retryHeaders,
      signal: requestSignal,
    });

    if (retryResponse.status === 401) {
      notifySessionExpired(startEpoch);
    }

    return parseResponse<T>(retryResponse);
  }

  return parseResponse<T>(response);
}

interface ExtractedError {
  code?: string;
  fallbackMessage?: string;
  status?: number;
  details?: unknown;
}

function extractErrorInfo(data: unknown, responseStatus: number): ExtractedError {
  if (!data) {
    return { status: responseStatus };
  }

  if (typeof data === 'string') {
    return { fallbackMessage: data, status: responseStatus };
  }

  if (typeof data === 'object') {
    const obj = data as Record<string, unknown>;

    // Suporta camelCase e PascalCase para compatibilidade com o backend
    const code =
      (typeof obj.code === 'string' && obj.code.trim()) ||
      (typeof obj.Code === 'string' && obj.Code.trim()) ||
      undefined;

    let fallbackMessage =
      (typeof obj.message === 'string' && obj.message.trim()) ||
      (typeof obj.Message === 'string' && obj.Message.trim()) ||
      undefined;

    const status =
      (typeof obj.status === 'number' && obj.status) ||
      (typeof obj.Status === 'number' && obj.Status) ||
      responseStatus;

    // Erros de validação do FluentValidation / ModelState (ex: { errors: { field: ["msg"] } })
    if (!fallbackMessage && obj.errors && typeof obj.errors === 'object') {
      const errorEntries = Object.entries(obj.errors as Record<string, unknown>);
      const messages: string[] = [];
      for (const [, fieldErrors] of errorEntries) {
        if (Array.isArray(fieldErrors)) {
          messages.push(...fieldErrors.map(String));
        } else if (typeof fieldErrors === 'string') {
          messages.push(fieldErrors);
        }
      }
      if (messages.length > 0) {
        fallbackMessage = messages.join(' ');
      }
    }

    if (!fallbackMessage && typeof obj.detail === 'string' && obj.detail.trim()) {
      fallbackMessage = obj.detail;
    }

    if (!fallbackMessage && typeof obj.title === 'string' && obj.title.trim()) {
      fallbackMessage = obj.title;
    }

    if (!fallbackMessage && typeof obj.error === 'string' && obj.error.trim()) {
      fallbackMessage = obj.error;
    }

    return { code, fallbackMessage, status, details: data };
  }

  return { status: responseStatus };
}

async function parseResponse<T>(response: Response): Promise<T> {
  const text = await response.text();
  let data: unknown = null;

  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }

  if (!response.ok) {
    const { code, fallbackMessage, status, details } = extractErrorInfo(data, response.status);
    const currentLang = getCurrentLanguage();

    let displayMessage: string | undefined;

    // 1. Se veio código de erro estável, busca a tradução no dicionário do frontend
    if (code) {
      displayMessage = getErrorMessageByCode(code, currentLang);
    }

    // 2. Se o código for desconhecido ou não mapeado, usa a mensagem de fallback da API
    if (!displayMessage && fallbackMessage) {
      displayMessage = fallbackMessage;
    }

    // 3. Se for rate limit (429) e nenhuma mensagem foi resolvida, usa mensagem de rate limit
    if (!displayMessage && status === 429) {
      displayMessage = getRateLimitMessage(currentLang);
    }

    // 4. Se for 413 (Payload Too Large) sem código/mensagem (ex.: proxy/edge), usa File_TooLarge
    if (!displayMessage && status === 413) {
      displayMessage = getErrorMessageByCode('File_TooLarge', currentLang);
    }

    // 5. Fallback genérico no idioma ativo
    if (!displayMessage) {
      displayMessage = getDefaultErrorMessage(currentLang);
    }

    if (import.meta.env?.DEV) {
      console.warn(
        `[ApiError ${status}] Code: ${code ?? '(none)'} | Display: "${displayMessage}" | Fallback: "${fallbackMessage ?? '(none)'}"`
      );
    }

    throw new ApiError(displayMessage, status, code, fallbackMessage, details);
  }

  return data as T;
}


// ── Nest header helper ───────────────────────────────────────────────────────

const NEST_HEADER_EXCLUDED_PREFIXES = [
  '/api/auth',
  '/api/users',
  '/api/admin',
  '/api/nests/create',
];

function shouldIncludeNestHeader(path: string): boolean {
  return !NEST_HEADER_EXCLUDED_PREFIXES.some((prefix) => path.startsWith(prefix));
}

function buildNestHeaders(path: string, nestId?: string): Record<string, string> {
  if (nestId && shouldIncludeNestHeader(path)) {
    return { 'X-Nest-Id': nestId };
  }
  return {};
}

// ── Métodos públicos tipados ──────────────────────────────────────────────────

export const httpClient = {
  get<T>(
    path: string,
    nestId?: string,
    headers?: Record<string, string>,
    signal?: AbortSignal
  ): Promise<T> {
    return baseRequest<T>(path, {
      method: 'GET',
      headers: { ...buildNestHeaders(path, nestId), ...headers },
      skipRefresh: false,
      signal,
    });
  },

  post<T>(
    path: string,
    body?: unknown,
    options?: Pick<RequestOptions, 'skipRefresh' | 'headers' | 'signal'> & { nestId?: string }
  ): Promise<T> {
    return baseRequest<T>(path, {
      method: 'POST',
      body: body !== undefined ? JSON.stringify(body) : undefined,
      headers: { ...buildNestHeaders(path, options?.nestId), ...options?.headers },
      skipRefresh: options?.skipRefresh,
      signal: options?.signal,
    });
  },

  postForm<T>(
    path: string,
    body: FormData,
    options?: Pick<RequestOptions, 'skipRefresh' | 'headers' | 'signal'> & { nestId?: string }
  ): Promise<T> {
    return baseRequest<T>(path, {
      method: 'POST',
      body,
      headers: { ...buildNestHeaders(path, options?.nestId), ...options?.headers },
      skipRefresh: options?.skipRefresh,
      signal: options?.signal,
    });
  },

  put<T>(path: string, body?: unknown, nestId?: string, signal?: AbortSignal): Promise<T> {
    return baseRequest<T>(path, {
      method: 'PUT',
      body: body !== undefined ? JSON.stringify(body) : undefined,
      headers: buildNestHeaders(path, nestId),
      signal,
    });
  },

  patch<T>(path: string, body?: unknown, nestId?: string, signal?: AbortSignal): Promise<T> {
    return baseRequest<T>(path, {
      method: 'PATCH',
      body: body !== undefined ? JSON.stringify(body) : undefined,
      headers: buildNestHeaders(path, nestId),
      signal,
    });
  },

  del<T = void>(path: string, nestId?: string, signal?: AbortSignal): Promise<T> {
    return baseRequest<T>(path, {
      method: 'DELETE',
      headers: buildNestHeaders(path, nestId),
      signal,
    });
  },

  /** Expõe o refresh para uso explícito (ex: checkSession, callback do Google) */
  refresh: refreshOnce,

  /** Espera um refresh em voo terminar (com sucesso ou não); não inicia nenhum. */
  settleRefresh: async (): Promise<void> => {
    await refreshState?.promise.catch(() => {});
  },

  /** Headers exigidos em chamadas autenticadas por cookie (logout). */
  csrfHeaders: (): Record<string, string> => ({ ...CSRF_HEADERS }),
};
