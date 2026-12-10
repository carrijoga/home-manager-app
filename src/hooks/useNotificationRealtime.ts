import * as signalR from '@microsoft/signalr';
import { useEffect, useRef, useState } from 'react';

import { ENDPOINTS } from '@/services/api/endpoints';
import { getFreshAccessToken } from '@/services/api/httpClient';
import { trackHubConnection } from '@/services/api/hubConnections';
import type { AppNotification } from '@/types';

export interface UseNotificationRealtimeOptions {
  enabled?: boolean;
  /**
   * Dono da conexão (id do usuário). Mudou → a conexão anterior é encerrada e uma nova é aberta:
   * notificações do usuário anterior nunca chegam ao próximo.
   */
  userKey?: string | null;
  onNotificationReceived?: (notification: AppNotification) => void;
}

export interface NotificationRealtimeHandle {
  connectionRef: React.MutableRefObject<signalR.HubConnection | null>;
  isConnected: boolean;
}

export const RECEIVE_NOTIFICATION_EVENT = 'ReceiveNotification';

/** Normaliza o payload do hub (camelCase ou PascalCase) para `AppNotification`. */
export function toAppNotification(raw: Record<string, unknown>): AppNotification {
  return {
    notificationId: String(
      raw?.notificationId ?? raw?.NotificationId ?? raw?.id ?? Math.random().toString()
    ),
    title: String(raw?.title ?? raw?.Title ?? 'Nova Notificação'),
    message: String(raw?.message ?? raw?.Message ?? ''),
    type: Number(raw?.type ?? raw?.Type ?? 0),
    isRead: Boolean(raw?.isRead ?? raw?.IsRead ?? false),
    isEnabled: Boolean(raw?.isEnabled ?? raw?.IsEnabled ?? true),
  };
}

export interface NotificationEventSource {
  on(event: string, handler: (raw: Record<string, unknown>) => void): void;
  off(event: string, handler: (raw: Record<string, unknown>) => void): void;
}

/**
 * Registra o listener de notificações e devolve o cleanup. Depois do cleanup (`cancelled`), um
 * evento atrasado da conexão antiga é ignorado e o handler é removido com `off()`.
 */
export function subscribeToNotifications(
  connection: NotificationEventSource,
  onNotification: (notification: AppNotification) => void
): () => void {
  let cancelled = false;
  const handler = (raw: Record<string, unknown>) => {
    if (cancelled) return;
    onNotification(toAppNotification(raw));
  };
  connection.on(RECEIVE_NOTIFICATION_EVENT, handler);
  return () => {
    cancelled = true;
    connection.off(RECEIVE_NOTIFICATION_EVENT, handler);
  };
}

/**
 * Hook para conexão em tempo real com o hub SignalR de notificações (/hubs/notifications).
 * Uma única montagem (NotificationContext), chaveada por usuário. Registra o listener do evento
 * 'ReceiveNotification' antes de iniciar a conexão.
 */
export function useNotificationRealtime({
  enabled = true,
  userKey = null,
  onNotificationReceived,
}: UseNotificationRealtimeOptions = {}): NotificationRealtimeHandle {
  const connectionRef = useRef<signalR.HubConnection | null>(null);
  const [isConnected, setIsConnected] = useState(false);

  const onNotificationRef = useRef(onNotificationReceived);
  useEffect(() => {
    onNotificationRef.current = onNotificationReceived;
  }, [onNotificationReceived]);

  useEffect(() => {
    if (!enabled || !userKey) return;

    let cancelled = false;
    const url = ENDPOINTS.notificationsHub();

    const connection = new signalR.HubConnectionBuilder()
      .withUrl(url, {
        // Assíncrono: renova o token em memória se faltar ou vencer em < 60 s. Chamado a cada
        // (re)conexão, então uma reconexão após refresh usa o token novo.
        accessTokenFactory: getFreshAccessToken,
        withCredentials: true,
      })
      .withAutomaticReconnect()
      .configureLogging(
        import.meta.env.DEV ? signalR.LogLevel.Information : signalR.LogLevel.Warning
      )
      .build();

    connectionRef.current = connection;
    const untrack = trackHubConnection(connection);

    // Registrar o listener do evento ANTES de iniciar a conexão
    const unsubscribe = subscribeToNotifications(connection, (notification) => {
      if (import.meta.env.DEV) {
        console.info('[useNotificationRealtime] Received notification:', notification);
      }
      onNotificationRef.current?.(notification);
    });

    connection.onreconnected(() => {
      if (!cancelled) setIsConnected(true);
    });
    connection.onreconnecting(() => {
      if (!cancelled) setIsConnected(false);
    });
    connection.onclose(() => {
      if (!cancelled) setIsConnected(false);
    });

    connection
      .start()
      .then(() => {
        if (!cancelled) setIsConnected(true);
      })
      .catch((err) => {
        if (import.meta.env.DEV) {
          console.warn('[useNotificationRealtime] failed to connect to notifications hub:', err);
        }
      });

    return () => {
      cancelled = true;
      unsubscribe();
      untrack();
      connection.stop().catch(() => {});
      if (connectionRef.current === connection) connectionRef.current = null;
      setIsConnected(false);
    };
  }, [enabled, userKey]);

  return { connectionRef, isConnected };
}
