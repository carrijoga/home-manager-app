/**
 * Tokens de uso único que chegam por link (reset de senha, verificação de e-mail) são segredos:
 * a página lê o valor e o tira da barra de endereço na hora, para não ficar no histórico, em
 * favoritos, em capturas de tela nem no Referer.
 */

/** Lê um parâmetro da query atual (`window.location.search`). */
export function readQueryParam(name: string, search: string = window.location.search): string | null {
  const value = new URLSearchParams(search).get(name);
  return value && value.trim() ? value.trim() : null;
}

/**
 * Remove os parâmetros da URL atual com `history.replaceState` (sem nova entrada no histórico),
 * preservando `history.state` (usado pelo React Router) e o hash. Não faz nada se não houver o que remover.
 */
export function stripQueryParams(names: string[]): void {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  let changed = false;
  for (const name of names) {
    if (url.searchParams.has(name)) {
      url.searchParams.delete(name);
      changed = true;
    }
  }
  if (!changed) return;
  const search = url.searchParams.toString();
  window.history.replaceState(
    window.history.state,
    '',
    `${url.pathname}${search ? `?${search}` : ''}${url.hash}`
  );
}

// ── Captura no bootstrap ──────────────────────────────────────────────────────

/** Rotas cujo `?token=` é lido pela página (reset de senha e verificação de e-mail). */
const PAGE_TOKEN_PATHS = ['/recovery-password', '/reset-password', '/verify-email'];

const capturedTokens = new Map<string, string>();

function normalizedPath(pathname: string): string {
  const lower = pathname.toLowerCase().replace(/\/+$/, '');
  return lower || '/';
}

/**
 * Chamado em `main.tsx` antes de montar o React: tira da barra de endereço os tokens de uso único
 * **antes** de qualquer chunk lazy, refresh de sessão, requisição externa ou cache do service worker.
 * - `/recovery-password`, `/reset-password`, `/verify-email`: `?token=` fica só em memória
 *   (`getCapturedUrlToken`).
 * - `/invite?token=`: vai para o convite pendente em sessionStorage (fluxo existente); com `?code=`
 *   o token é descartado.
 * - `?inviteToken=` (links legados em /login e /register): convite pendente.
 */
export function captureUrlSecrets(
  setPendingInviteToken: (token: string) => void,
  clearPendingInviteToken: () => void
): void {
  if (typeof window === 'undefined') return;
  const path = normalizedPath(window.location.pathname);
  const token = readQueryParam('token');
  const legacyInviteToken = readQueryParam('inviteToken');
  const toStrip: string[] = [];

  if (token && PAGE_TOKEN_PATHS.includes(path)) {
    capturedTokens.set(path, token);
    toStrip.push('token');
  } else if (token && path === '/invite') {
    if (readQueryParam('code')) clearPendingInviteToken();
    else setPendingInviteToken(token);
    toStrip.push('token');
  }
  if (legacyInviteToken) {
    setPendingInviteToken(legacyInviteToken);
    toStrip.push('inviteToken');
  }
  if (toStrip.length) stripQueryParams(toStrip);
}

/** Token capturado no bootstrap para a rota atual (ou `null`). Não o apaga: StrictMode lê duas vezes. */
export function getCapturedUrlToken(pathname: string = window.location.pathname): string | null {
  return capturedTokens.get(normalizedPath(pathname)) ?? null;
}

/** Esquece o token capturado (após uso). */
export function clearCapturedUrlToken(pathname: string = window.location.pathname): void {
  capturedTokens.delete(normalizedPath(pathname));
}
