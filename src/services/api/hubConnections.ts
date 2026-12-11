/**
 * Registro e ciclo de vida das conexões SignalR abertas.
 *
 * - `resetClientState()` (logout, sessão expirada, troca de usuário) chama `stopAllHubConnections()`
 *   para encerrar todas as conexões imediatamente — sem esperar o desmonte dos componentes e sem
 *   loop de reconexão.
 * - `createHubLifecycle()` coordena `accessTokenFactory`, `IRetryPolicy` (bounded e vinculada ao
 *   `epoch` da sessão) e recuperação de fechamento iniciado pelo servidor sem `allowReconnect`
 *   (caso de `CloseOnAuthenticationExpiration` no ASP.NET Core SignalR, onde o cliente pula
 *   `withAutomaticReconnect()` e vai direto para `onclose`).
 */

import type { IRetryPolicy, RetryContext } from '@microsoft/signalr';

import { getSessionEpoch } from './authSession';
import { type FreshAccessTokenOptions, getFreshAccessToken } from './httpClient';

export interface StoppableConnection {
  stop(): Promise<void>;
}

const connections = new Set<StoppableConnection>();

/** Registra uma conexão; devolve a função que a remove do registro (chame no cleanup do efeito). */
export function trackHubConnection(connection: StoppableConnection): () => void {
  connections.add(connection);
  return () => {
    connections.delete(connection);
  };
}

export function trackedHubConnectionCount(): number {
  return connections.size;
}

/** Para e esquece todas as conexões registradas. Erros de `stop()` são ignorados. */
export async function stopAllHubConnections(): Promise<void> {
  const all = [...connections];
  connections.clear();
  await Promise.all(all.map((connection) => connection.stop().catch(() => {})));
}

// ── Ciclo de vida resiliente a CloseOnAuthenticationExpiration ───────────────

export interface ManagedHubConnection extends StoppableConnection {
  start(): Promise<void>;
  onreconnecting(callback: (error?: Error) => void): void;
  onreconnected(callback: (connectionId?: string) => void): void;
  onclose(callback: (error?: Error) => void): void;
}

export interface HubLifecycleOptions {
  onConnectedChange: (connected: boolean) => void;
  onStartError?: (err: unknown) => void;
  /** Atrasos (ms) do `withAutomaticReconnect`. Padrão: `[0, 2000, 10000, 30000]`. */
  reconnectDelaysMs?: readonly number[];
  /** Atrasos (ms) para recuperação após `onclose` sem `allowReconnect`. Padrão: `[500, 2000, 10000, 30000]`. */
  closeRecoveryDelaysMs?: readonly number[];
  /** Injetável em testes; padrão: `getFreshAccessToken`. */
  tokenFactory?: (options?: FreshAccessTokenOptions) => Promise<string>;
  /** Injetável em testes; padrão: `getSessionEpoch`. */
  readSessionEpoch?: () => number;
}

export interface HubLifecycleController {
  /** Passado ao `HubConnectionBuilder.withUrl(url, { accessTokenFactory })`. */
  accessTokenFactory: () => Promise<string>;
  /** Passado ao `HubConnectionBuilder.withAutomaticReconnect(reconnectPolicy)`. */
  reconnectPolicy: IRetryPolicy;
  /** Liga callbacks, registra no tracking global e inicia a conexão. */
  attachAndStart(connection: ManagedHubConnection): void;
  /** Encerra definitivamente (cleanup ou `stopAllHubConnections`): impede qualquer reconexão. */
  stop(): Promise<void>;
}

const DEFAULT_RECONNECT_DELAYS_MS: readonly number[] = [0, 2_000, 10_000, 30_000];
const DEFAULT_CLOSE_RECOVERY_DELAYS_MS: readonly number[] = [500, 2_000, 10_000, 30_000];

function isAuthExpiryError(error: unknown): boolean {
  const message =
    error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  return /authentication\s+expired|\b401\b|unauthorized/i.test(message);
}

export function createHubLifecycle(options: HubLifecycleOptions): HubLifecycleController {
  const {
    onConnectedChange,
    onStartError,
    reconnectDelaysMs = DEFAULT_RECONNECT_DELAYS_MS,
    closeRecoveryDelaysMs = DEFAULT_CLOSE_RECOVERY_DELAYS_MS,
    tokenFactory = getFreshAccessToken,
    readSessionEpoch = getSessionEpoch,
  } = options;

  const startEpoch = readSessionEpoch();
  let stopped = false;
  let connection: ManagedHubConnection | null = null;
  let untrack: (() => void) | null = null;
  let lastToken: string | null = null;
  let rejectTokenOnNextFetch: string | null = null;
  let closeRejectedToken: string | null = null;
  let wasReconnecting = false;
  let closeRecoveryAttempts = 0;
  let recoveryTimer: ReturnType<typeof setTimeout> | null = null;

  const isSessionActive = () => !stopped && readSessionEpoch() === startEpoch;

  const clearRecoveryTimer = () => {
    if (recoveryTimer !== null) {
      clearTimeout(recoveryTimer);
      recoveryTimer = null;
    }
  };

  const accessTokenFactory = async (): Promise<string> => {
    if (!isSessionActive()) return '';
    const rejectToken = rejectTokenOnNextFetch;
    rejectTokenOnNextFetch = null;
    const token = await tokenFactory(rejectToken ? { rejectToken } : undefined);
    if (!isSessionActive()) return '';
    if (token) lastToken = token;
    return token;
  };

  const reconnectPolicy: IRetryPolicy = {
    nextRetryDelayInMilliseconds(retryContext: RetryContext): number | null {
      if (!isSessionActive()) return null;
      // Só força refresh em reconexão automática se o erro indicar expiração/401;
      // em queda de rede comum com token ainda válido (> 60 s), evita refresh desnecessário.
      if (lastToken && isAuthExpiryError(retryContext.retryReason)) {
        rejectTokenOnNextFetch = lastToken;
      }
      return reconnectDelaysMs[retryContext.previousRetryCount] ?? null;
    },
  };

  const scheduleCloseRecovery = () => {
    if (!isSessionActive() || !connection) return;
    if (closeRecoveryAttempts >= closeRecoveryDelaysMs.length) return;
    const delayMs = closeRecoveryDelaysMs[closeRecoveryAttempts++];
    clearRecoveryTimer();

    recoveryTimer = setTimeout(() => {
      recoveryTimer = null;
      void runCloseRecovery();
    }, delayMs);
  };

  const runCloseRecovery = async () => {
    if (!isSessionActive() || !connection) return;

    // Renova o token antes de chamar `start()` (cobre `CloseOnAuthenticationExpiration` mesmo
    // sob clock skew, compartilhando o refresh singleton entre todos os hubs abertos).
    // Usa o token vigente no momento do `onclose` (`closeRejectedToken`), assim uma segunda
    // tentativa após erro transitório de `start()` não dispara refresh redundante.
    const token = await tokenFactory(
      closeRejectedToken ? { rejectToken: closeRejectedToken } : undefined
    );
    if (!isSessionActive() || !connection) {
      return;
    }
    // Falha transitória no refresh (rede, timeout, 5xx, 429): sessão continua ativa, mas sem token
    // novo — não tenta `start()` sem autenticação e segue o backoff limitado até recuperar.
    if (!token) {
      scheduleCloseRecovery();
      return;
    }
    lastToken = token;
    // Já renovado acima; o `accessTokenFactory` disparado por `start()` reutiliza o token fresco.
    rejectTokenOnNextFetch = null;

    const target = connection;
    try {
      await target.start();
      if (!isSessionActive()) {
        await target.stop().catch(() => {});
        return;
      }
      closeRecoveryAttempts = 0;
      closeRejectedToken = null;
      wasReconnecting = false;
      onConnectedChange(true);
    } catch (err) {
      onStartError?.(err);
      if (isSessionActive()) {
        if (isAuthExpiryError(err) && lastToken) {
          closeRejectedToken = lastToken;
        }
        scheduleCloseRecovery();
      }
    }
  };

  const stop = async (): Promise<void> => {
    if (stopped) return;
    stopped = true;
    clearRecoveryTimer();
    const dropTrack = untrack;
    untrack = null;
    dropTrack?.();
    const target = connection;
    connection = null;
    onConnectedChange(false);
    if (target) {
      await target.stop().catch(() => {});
    }
  };

  const attachAndStart = (hubConnection: ManagedHubConnection): void => {
    if (!isSessionActive()) {
      void hubConnection.stop().catch(() => {});
      return;
    }
    connection = hubConnection;
    untrack = trackHubConnection({ stop });

    hubConnection.onreconnecting(() => {
      wasReconnecting = true;
      if (isSessionActive()) onConnectedChange(false);
    });

    hubConnection.onreconnected(() => {
      wasReconnecting = false;
      closeRecoveryAttempts = 0;
      rejectTokenOnNextFetch = null;
      if (isSessionActive()) onConnectedChange(true);
    });

    hubConnection.onclose((error) => {
      const exhaustedAutomaticReconnect = wasReconnecting;
      wasReconnecting = false;
      if (!stopped) onConnectedChange(false);

      // Logout, sessão expirada, troca de usuário ou unmount: nunca reconecta.
      if (!isSessionActive()) return;

      // Se `withAutomaticReconnect` já tentou e esgotou, não duplica outro ciclo de retries.
      if (exhaustedAutomaticReconnect) return;

      // Fechamento direto pelo servidor sem `allowReconnect` (ex.: `CloseOnAuthenticationExpiration`):
      // só força refresh imediato se o fechamento indicar expiração de autenticação (ou se o token
      // já estiver vencendo, tratado por `getFreshAccessToken`); se `start()` falhar com 401 depois,
      // o retry seguinte também força refresh.
      closeRejectedToken = isAuthExpiryError(error) ? lastToken : null;
      scheduleCloseRecovery();
    });

    hubConnection
      .start()
      .then(() => {
        if (!isSessionActive()) {
          void hubConnection.stop().catch(() => {});
          return;
        }
        closeRecoveryAttempts = 0;
        onConnectedChange(true);
      })
      .catch((err) => {
        onStartError?.(err);
      });
  };

  return {
    accessTokenFactory,
    reconnectPolicy,
    attachAndStart,
    stop,
  };
}
