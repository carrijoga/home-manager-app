import * as signalR from '@microsoft/signalr';
import type React from 'react';
import { useEffect, useRef, useState } from 'react';

import { createHubLifecycle } from '@/services/api/hubConnections';

export interface SignalRHandle {
  connectionRef: React.MutableRefObject<signalR.HubConnection | null>;
  isConnected: boolean;
}

export function useSignalR(url: string | null): SignalRHandle {
  const connectionRef = useRef<signalR.HubConnection | null>(null);
  const [isConnected, setIsConnected] = useState(false);

  useEffect(() => {
    if (!url) return;

    const lifecycle = createHubLifecycle({
      onConnectedChange: setIsConnected,
      onStartError: (err) => {
        if (import.meta.env?.DEV) {
          console.warn('[useSignalR] failed to connect:', err);
        }
      },
    });

    const connection = new signalR.HubConnectionBuilder()
      .withUrl(url, {
        // Assíncrono: renova o token em memória se faltar, vencer em < 60 s ou após expiração
        // no servidor (`CloseOnAuthenticationExpiration`).
        accessTokenFactory: lifecycle.accessTokenFactory,
        withCredentials: true,
      })
      .withAutomaticReconnect(lifecycle.reconnectPolicy)
      .configureLogging(
        import.meta.env?.DEV ? signalR.LogLevel.Information : signalR.LogLevel.Warning
      )
      .build();

    connectionRef.current = connection;
    lifecycle.attachAndStart(connection);

    return () => {
      void lifecycle.stop();
      if (connectionRef.current === connection) connectionRef.current = null;
      setIsConnected(false);
    };
  }, [url]);

  return { connectionRef, isConnected };
}
