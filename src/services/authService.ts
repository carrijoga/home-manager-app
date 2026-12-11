import { getCurrentLanguage, getRateLimitMessage } from '@/i18n';
import { toSafeLocalPath } from '@/lib/safeRedirect';
import { mockNotifications } from '@/mocks/data';
import type {
  AuthProvidersResponse,
  AuthTokenResponse,
  LoginRequest,
  RegisterRequest,
  RequestPasswordRecovery,
  ResetPasswordRequest,
} from '@/schemas/auth';
import {
  AuthProvidersResponseSchema,
  LoginRequestSchema,
  RegisterRequestSchema,
  RequestPasswordRecoverySchema,
  ResetPasswordRequestSchema,
  VerifyEmailRequestSchema,
} from '@/schemas/auth';
import type { UserProfileResponse } from '@/schemas/user';
import { UserProfileResponseSchema } from '@/schemas/user';

import { clearSession, hasUsableAccessToken, removeLegacyTokens, setSession } from './api/authSession';
import { API_BASE_URL, DATA_MODE } from './api/config';
import { ENDPOINTS } from './api/endpoints';
import { ApiError, httpClient, storeAuthTokenResponse } from './api/httpClient';
import { resetClientState } from './clientState';

export type {
  AuthProvidersResponse,
  AuthTokenResponse,
  LoginRequest,
  RegisterRequest,
  RequestPasswordRecovery,
  ResetPasswordRequest,
  UserProfileResponse,
};

export { ApiError } from './api/httpClient';

// ── Mock user (usado quando DATA_MODE === 'mock') ─────────────────────────────

export const MOCK_USER_PROFILE: UserProfileResponse = {
  userId: 'user-mock-0001',
  firstName: 'João',
  lastName: 'Mock',
  fullName: 'João Mock',
  callbyName: 'João',
  username: 'usuario_mock',
  email: 'mock@ninho.local',
  profilePictureUrl: null,
  avatarSlug: 'face-beaming',
  emailVerified: true,
  profile: {
    profileId: 'mock-profile-id-0000-0000-000000001',
    userId: 'mock-user-id-0000-0000-000000000001',
    configuration: {
      userConfigurationId: 'mock-config-id-0000-0000-000000000001',
      theme: 0,
      language: 0,
      city: null,
      allowLocationByIp: false,
      allowLocationByGps: false,
      notifyInformative: true,
      notifyWarning: true,
      notifyError: true,
      notifySuccess: true,
      shareDataForAnalytics: false,
      profileId: 'mock-profile-id-0000-0000-000000001',
    },
    notifications: mockNotifications,
  },
  nests: [
    {
      userId: 'mock-user-id-0000-0000-000000000001',
      nestId: 'mock-nest-id-0000-0000-000000000001',
      name: 'Ninho Mock',
      icon: null,
      isDefault: true,
      role: 3,
      joinedAt: new Date().toString(),
    },
  ],
};

// ── Geração de username sugerido ──────────────────────────────────────────────

export async function generateUsername(
  firstName: string,
  lastName: string
): Promise<{ username: string }> {
  if (!firstName || !lastName) {
    throw new ApiError('O nome e sobrenome são obrigatórios.', 400);
  }
  const params = new URLSearchParams({ firstName, lastName });
  return httpClient.post<{ username: string }>(
    `${ENDPOINTS.users.usernamePreview}?${params}`,
    undefined,
    { skipRefresh: false }
  );
}

// ── Sessão ────────────────────────────────────────────────────────────────────

/**
 * Restaura a sessão ao carregar a página. O access token só existe em memória, então após um reload
 * a sessão é recuperada pelo cookie HttpOnly de refresh (`POST /api/auth/refresh`). Sem cookie
 * válido → `false` (visitante anônimo; não é "sessão expirada").
 */
export async function checkSession(): Promise<boolean> {
  removeLegacyTokens();
  if (DATA_MODE === 'mock') return true;
  if (hasUsableAccessToken(0)) return true;
  try {
    await httpClient.refresh();
    return true;
  } catch {
    return false;
  }
}

// ── Autenticação ──────────────────────────────────────────────────────────────

/**
 * Cadastro sem oráculo de existência de conta: a API responde 201 com corpo vazio tanto para
 * e-mail novo quanto para e-mail já cadastrado, sem criar sessão nem emitir cookies/tokens.
 */
export async function register(payload: RegisterRequest): Promise<void> {
  if (DATA_MODE === 'mock') {
    await new Promise((resolve) => setTimeout(resolve, 100));
    return;
  }
  RegisterRequestSchema.parse(payload);
  const registerHeaders: Record<string, string> = {};
  if (payload.turnstileToken) {
    registerHeaders['cf-turnstile-response'] = payload.turnstileToken;
  }
  await httpClient.post<void>(ENDPOINTS.auth.register, payload, {
    skipRefresh: true,
    headers: registerHeaders,
  });
}

/**
 * Login por senha. A resposta `{ accessToken, accessTokenExpiresAtUtc }` vai só para a memória; o
 * refresh token chega como cookie HttpOnly. Antes de gravar a sessão nova, o estado do cliente é
 * zerado (troca de usuário), mantendo apenas o convite pendente aberto nesta aba.
 */
export async function login(payload: LoginRequest): Promise<AuthTokenResponse> {
  if (DATA_MODE === 'mock') {
    if (!payload.usernameOrEmail?.includes('@')) {
      throw new ApiError('Informe um e-mail válido (com @) para o modo mock.', 400);
    }
    const mockTokens: AuthTokenResponse = { accessToken: 'mock-access-token' };
    resetClientState({ keepPendingInvite: true });
    setSession({ accessToken: mockTokens.accessToken, expiresAtMs: null });
    return new Promise((resolve) => setTimeout(() => resolve(mockTokens), 200));
  }

  LoginRequestSchema.parse(payload);
  const loginHeaders: Record<string, string> = {};
  if (payload.turnstileToken) {
    loginHeaders['cf-turnstile-response'] = payload.turnstileToken;
  }
  const response = await httpClient.post<unknown>(ENDPOINTS.auth.login, payload, {
    skipRefresh: true,
    headers: loginHeaders,
  });

  resetClientState({ keepPendingInvite: true });
  if (!storeAuthTokenResponse(response)) {
    throw new ApiError('Resposta de login inválida.', 500);
  }
  return response as AuthTokenResponse;
}

/** Provedores externos habilitados no ambiente (`GET /api/auth/providers`). Falha → nenhum. */
export async function getAuthProviders(): Promise<AuthProvidersResponse> {
  if (DATA_MODE === 'mock') return { google: false };
  try {
    const raw = await httpClient.get<unknown>(ENDPOINTS.auth.providers);
    const parsed = AuthProvidersResponseSchema.safeParse(raw);
    return parsed.success ? parsed.data : { google: false };
  } catch {
    return { google: false };
  }
}

/**
 * URL de navegação para iniciar o login com Google no backend. O backend conduz o OAuth (state,
 * PKCE, client secret) e volta para `/auth/google/callback?returnUrl=<local>`. `returnUrl` é
 * sempre um caminho local validado.
 */
export function buildGoogleLoginUrl(returnUrl?: string | null): string {
  const base = (API_BASE_URL || '').replace(/\/$/, '');
  const params = new URLSearchParams({ returnUrl: toSafeLocalPath(returnUrl) });
  return `${base}${ENDPOINTS.auth.google}?${params.toString()}`;
}

/**
 * Conclui o login com Google na volta do backend: o cookie de refresh já foi emitido, então a
 * sessão é obtida por refresh (o token nunca vem na URL). Zera o estado anterior (troca de usuário).
 */
export async function completeGoogleLogin(): Promise<void> {
  // O checkSession do carregamento da página pode já estar renovando com o cookie novo; espera ele
  // terminar para que o reset (que invalida refreshes em voo) não derrube a chamada abaixo.
  await httpClient.settleRefresh();
  resetClientState({ keepPendingInvite: true });
  if (DATA_MODE === 'mock') {
    setSession({ accessToken: 'mock-access-token', expiresAtMs: null });
    return;
  }
  await httpClient.refresh();
}

/**
 * Logout: `POST /api/auth/logout` sem corpo, com cookie e header CSRF. O token em memória é apagado
 * **antes** da chamada (nenhuma requisição concorrente sai mais com ele, e refreshes em voo são
 * descartados pelo epoch); o estado do cliente é zerado no `finally`. Falha de rede/servidor no
 * POST é absorvida: localmente a sessão termina de qualquer jeito. O convite pendente é descartado
 * (InviteAccept "trocar de conta" o regrava de propósito depois).
 */
export async function logout(): Promise<void> {
  clearSession();
  if (DATA_MODE === 'mock') {
    resetClientState();
    return;
  }
  try {
    await httpClient.post<void>(ENDPOINTS.auth.logout, undefined, {
      skipRefresh: true,
      headers: httpClient.csrfHeaders(),
    });
  } catch (err) {
    if (import.meta.env?.DEV) console.warn('[authService] logout request failed', err);
  } finally {
    resetClientState();
  }
}

export async function refreshToken(): Promise<void> {
  return httpClient.refresh();
}

export async function requestPasswordRecovery(
  payload: RequestPasswordRecovery
): Promise<{ message?: string }> {
  if (DATA_MODE === 'mock') {
    return new Promise((resolve) =>
      setTimeout(() => resolve({ message: 'Instruções enviadas para o seu e-mail.' }), 200)
    );
  }
  RequestPasswordRecoverySchema.parse(payload);
  const emailVal = payload.userEmail;
  const headers: Record<string, string> = {};
  if (payload.turnstileToken) {
    headers['cf-turnstile-response'] = payload.turnstileToken;
  }
  return httpClient.post<{ message?: string }>(
    ENDPOINTS.security.requestPasswordRecovery,
    { userEmail: emailVal, email: emailVal, turnstileToken: payload.turnstileToken },
    { skipRefresh: true, headers }
  );
}

/** Reset de senha: corpo JSON `{ token, newPassword }`, nada na query (a API recusa query). */
export async function resetPassword(payload: ResetPasswordRequest): Promise<{ message?: string }> {
  if (DATA_MODE === 'mock') {
    return new Promise((resolve) =>
      setTimeout(() => resolve({ message: 'Senha redefinida com sucesso!' }), 200)
    );
  }
  const { token, newPassword } = ResetPasswordRequestSchema.parse(payload);
  return httpClient.post<{ message?: string }>(
    ENDPOINTS.security.resetPassword,
    { token, newPassword },
    { skipRefresh: true }
  );
}

/** Confirma o e-mail com o token do link (`POST /api/auth/email/verify`, anônimo). */
export async function verifyEmail(token: string): Promise<void> {
  if (DATA_MODE === 'mock') {
    return new Promise((resolve) => setTimeout(resolve, 200));
  }
  const body = VerifyEmailRequestSchema.parse({ token });
  await httpClient.post<void>(ENDPOINTS.auth.emailVerify, body, { skipRefresh: true });
}

/**
 * Classifica falhas de verificação de e-mail: `true` apenas para rejeição definitiva do token
 * (código de token inválido ou 4xx definitivo, excluindo 408 timeout e 429 rate limit).
 * Falhas transitórias (erro de rede, timeout, 429, 5xx) retornam `false` para preservar o token.
 */
export function isDefinitiveEmailVerificationError(error: unknown): boolean {
  const obj = (error && typeof error === 'object' ? error : {}) as {
    code?: unknown;
    status?: unknown;
  };
  if (obj.code === 'Auth_EmailVerificationTokenInvalid') return true;
  if (typeof obj.status === 'number') {
    return obj.status >= 400 && obj.status < 500 && obj.status !== 408 && obj.status !== 429;
  }
  return false;
}

/**
 * Mensagem para falha no reenvio: 429 (rate limit da API) → mensagem de "muitas tentativas" no
 * idioma ativo; outros erros → `fallback`.
 */
export function resendVerificationErrorMessage(error: unknown, fallback: string): string {
  const status = (error && typeof error === 'object' ? (error as { status?: unknown }).status : undefined);
  return status === 429 ? getRateLimitMessage(getCurrentLanguage()) : fallback;
}

/** Reenvia o link de verificação para o e-mail do usuário logado (`POST /api/auth/email/resend`). */
export async function resendVerificationEmail(): Promise<void> {
  if (DATA_MODE === 'mock') {
    return new Promise((resolve) => setTimeout(resolve, 200));
  }
  await httpClient.post<void>(ENDPOINTS.auth.emailResend);
}

// ── Perfil do usuário ─────────────────────────────────────────────────────────

export async function getUserProfile(): Promise<UserProfileResponse> {
  if (DATA_MODE === 'mock') {
    return new Promise((resolve) => setTimeout(() => resolve(MOCK_USER_PROFILE), 100));
  }

  const raw = await httpClient.get<unknown>(ENDPOINTS.users.meProfile);
  const result = UserProfileResponseSchema.safeParse(raw);

  if (!result.success) {
    if (import.meta.env.DEV) {
      console.warn('[authService] getUserProfile: schema inesperado', result.error.flatten());
    }
    // Retorna os dados brutos com cast para não travar a UI em produção
    return raw as UserProfileResponse;
  }

  return result.data;
}
