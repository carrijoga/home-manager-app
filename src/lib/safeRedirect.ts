/**
 * Validação de destinos de redirecionamento vindos da URL (ex.: `returnUrl` do callback do Google).
 * Só caminhos locais da própria SPA são aceitos; qualquer outra coisa cai no fallback.
 */

export const DEFAULT_AFTER_LOGIN_PATH = '/dashboard';

// Rotas que não fazem sentido como destino pós-login (evita laços).
const BLOCKED_PREFIXES = ['/auth/google/callback', '/login', '/register'];

const PROBE_ORIGIN = 'https://local.invalid';

function decodeRepeatedly(value: string): string | null {
  let current = value;
  for (let i = 0; i < 5; i++) {
    let next: string;
    try {
      next = decodeURIComponent(current);
    } catch {
      return null;
    }
    if (next === current) return current;
    current = next;
  }
  return null; // codificação aninhada demais: suspeito
}

/**
 * Devolve `value` se for um caminho local seguro (`/x`, com query/hash opcionais), senão `fallback`.
 * Recusa: vazio, absoluto (`https://x`), protocol-relative (`//x`), barra invertida (`/\x`, `\x`),
 * formas codificadas (`/%2F%2Fx`, `%5C`), caracteres de controle, segmentos `..`/`.` (literais ou
 * codificados, ex.: `/a/..//x`, `/a/%2e%2e//x`) e qualquer coisa cujo caminho **normalizado** pelo
 * parser de URL não comece por uma única `/` na mesma origem. O valor devolvido é sempre o caminho
 * normalizado (nunca o texto original).
 */
export function toSafeLocalPath(
  value: string | null | undefined,
  fallback: string = DEFAULT_AFTER_LOGIN_PATH
): string {
  if (typeof value !== 'string') return fallback;
  const raw = value.trim();
  if (!raw || raw.length > 2048) return fallback;

  const decoded = decodeRepeatedly(raw);
  if (decoded === null) return fallback;

  for (const candidate of [raw, decoded]) {
    if (!candidate.startsWith('/')) return fallback;
    if (candidate.startsWith('//')) return fallback;
    if (candidate.includes('\\')) return fallback;
    // eslint-disable-next-line no-control-regex
    if (/[\u0000-\u001f\u007f]/.test(candidate)) return fallback;
    // Segmentos de navegação relativa (antes da query/hash), em qualquer forma.
    const pathPart = candidate.split(/[?#]/, 1)[0];
    if (pathPart.split('/').some((segment) => segment === '..' || segment === '.')) return fallback;
  }

  let parsed: URL;
  try {
    parsed = new URL(raw, PROBE_ORIGIN);
  } catch {
    return fallback;
  }
  if (parsed.origin !== PROBE_ORIGIN) return fallback;

  // Revalida o resultado normalizado: é ele que o navegador/router vai usar.
  const pathname = parsed.pathname;
  if (!pathname.startsWith('/') || pathname.startsWith('//')) return fallback;
  if (pathname.includes('\\')) return fallback;
  const decodedPathname = decodeRepeatedly(pathname);
  if (decodedPathname === null || decodedPathname.startsWith('//') || decodedPathname.includes('\\')) {
    return fallback;
  }
  if (decodedPathname.split('/').some((segment) => segment === '..' || segment === '.')) return fallback;

  const lower = decodedPathname.toLowerCase();
  if (BLOCKED_PREFIXES.some((prefix) => lower === prefix || lower.startsWith(`${prefix}/`))) {
    return fallback;
  }
  return `${pathname}${parsed.search}${parsed.hash}`;
}
