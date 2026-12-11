/**
 * Limpeza única do estado do cliente ligado a uma sessão/usuário.
 *
 * `resetClientState()` é chamado em: logout, sessão expirada e troca de usuário (login de outra
 * conta). Garante que nada do usuário anterior sobreviva na aba: token em memória, refresh em voo
 * (via epoch), conexões SignalR, caches de módulo, preferências com dado pessoal e chaves legadas.
 *
 * Caches de módulo se registram com `registerClientStateReset` no próprio módulo (ex.:
 * `clearCategoryCache` em `hooks/useCategories.ts`), para que este arquivo não dependa de React.
 * Estado React (usuário, nest ativo, notificações) é limpo pelo `AppContext`.
 */

import { NOTIFICATION_PREFERENCES_STORAGE_KEY } from '@/lib/notificationPreferences';
import { clearPendingInvite } from '@/lib/pendingInvite';
import { WEATHER_PREFERENCES_STORAGE_KEY } from '@/lib/weatherPreferences';

import { clearSession, registerSessionResetHandler, removeLegacyTokens } from './api/authSession';
import { stopAllHubConnections } from './api/hubConnections';

type ResetFn = () => void;

const resetters = new Map<string, ResetFn>();

/** Registra a limpeza de um cache global. O nome evita registro duplicado (HMR). */
export function registerClientStateReset(name: string, fn: ResetFn): void {
  resetters.set(name, fn);
}

export function registeredClientStateResets(): string[] {
  return [...resetters.keys()];
}

/**
 * Chave de onboarding do Modo Mercado (compartilhada com `MarketOnboardingModal.tsx` sem criar
 * dependência de React neste módulo).
 */
export const MARKET_ONBOARDING_STORAGE_KEY = 'ninho_market_mode_onboarding_v1';

/**
 * Chaves de localStorage com dado pessoal ou estado por usuário que não é indexado por userId:
 * clima (coordenadas, cidade, consentimento de localização), preferências de notificação e
 * onboarding do Modo Mercado. Preferências de aparelho (tema, idioma, som) ficam.
 */
export const PER_USER_STORAGE_KEYS = [
  WEATHER_PREFERENCES_STORAGE_KEY,
  NOTIFICATION_PREFERENCES_STORAGE_KEY,
  MARKET_ONBOARDING_STORAGE_KEY,
] as const;

/**
 * Prefixos de chaves indexadas por usuário (`ninho_onboarding_<userId>`): todas são apagadas no
 * reset — o próximo usuário recarrega o seu estado do servidor; nada de outros usuários fica no aparelho.
 */
export const PER_USER_STORAGE_PREFIXES = ['ninho_onboarding_'] as const;

function clearPerUserStorage(): void {
  const storage = globalThis.localStorage;
  if (!storage) return;
  PER_USER_STORAGE_KEYS.forEach((key) => storage.removeItem(key));
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key && PER_USER_STORAGE_PREFIXES.some((prefix) => key.startsWith(prefix))) keys.push(key);
  }
  keys.forEach((key) => storage.removeItem(key));
}

export interface ResetClientStateOptions {
  /**
   * Mantém o convite pendente (sessionStorage). Usado no login/callback do Google: o convite foi
   * aberto nesta aba por quem está entrando agora (fluxo /invite → /login → /invite).
   * Logout e sessão expirada nunca mantêm (ver src/pages/AGENTS.md, fluxo de convite).
   */
  keepPendingInvite?: boolean;
}

export function resetClientState(options: ResetClientStateOptions = {}): void {
  clearSession();
  removeLegacyTokens();
  void stopAllHubConnections();

  for (const [name, fn] of resetters) {
    try {
      fn();
    } catch (err) {
      if (import.meta.env?.DEV) console.warn(`[resetClientState] ${name} falhou`, err);
    }
  }

  try {
    clearPerUserStorage();
  } catch {
    // storage indisponível
  }

  if (!options.keepPendingInvite) clearPendingInvite();
}

registerSessionResetHandler(() => resetClientState());
