/**
 * Registro das conexões SignalR abertas, para que `resetClientState()` (logout, sessão expirada,
 * troca de usuário) as encerre na hora — sem esperar o desmonte dos componentes que as abriram.
 */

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
