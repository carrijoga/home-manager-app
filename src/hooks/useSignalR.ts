import * as signalR from '@microsoft/signalr';
import type React from 'react';
import { useEffect, useRef, useState } from 'react';

import { getFreshAccessToken } from '@/services/api/httpClient';
import { trackHubConnection } from '@/services/api/hubConnections';

export interface SignalRHandle {
  connectionRef: React.MutableRefObject<signalR.HubConnection | null>;
  isConnected: boolean;
}

export function useSignalR(url: string | null): SignalRHandle {
  const connectionRef = useRef<signalR.HubConnection | null>(null);
  const [isConnected, setIsConnected] = useState(false);

  useEffect(() => {
    if (!url) return;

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

    connection.onreconnected(() => setIsConnected(true));
    connection.onreconnecting(() => setIsConnected(false));
    connection.onclose(() => setIsConnected(false));

    connection
      .start()
      .then(() => setIsConnected(true))
      .catch((err) => {
        if (import.meta.env.DEV) {
          console.warn('[useSignalR] failed to connect:', err);
        }
      });

    return () => {
      untrack();
      connection.stop().catch(() => {});
      connectionRef.current = null;
      setIsConnected(false);
    };
  }, [url]);

  return { connectionRef, isConnected };
}
