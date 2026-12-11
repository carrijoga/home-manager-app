/**
 * Validação de URLs externas/de anexo antes de abrir em nova aba (`window.open`).
 *
 * Permite apenas:
 * - URLs absolutas `https:`;
 * - caminhos relativos da própria origem (`/caminho`, sem `//` nem `\`);
 * - URLs `blob:` da própria origem (ex.: previews criados com `URL.createObjectURL`).
 *
 * Recusa `javascript:`, `data:`, `vbscript:`, `http:` externo, `file:`, `//host`, caracteres de
 * controle e qualquer outro esquema.
 */

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
}

export function toSafeAttachmentUrl(
  rawUrl: string | null | undefined,
  currentOrigin?: string
): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  if (hasControlChars(rawUrl)) return null;

  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed === '#') return null;

  const resolvedOrigin =
    currentOrigin ?? (typeof window !== 'undefined' ? window.location.origin : undefined);

  // Caminho relativo na mesma origem (ex.: `/attachments/123`). Rejeita `//host` e `/\host`.
  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//') || trimmed.startsWith('/\\') || trimmed.includes('\\')) {
      return null;
    }
    const base = resolvedOrigin || 'https://local.invalid';
    try {
      const parsed = new URL(trimmed, base);
      if (parsed.origin !== new URL(base).origin) return null;
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
      return `${parsed.pathname}${parsed.search}${parsed.hash}`;
    } catch {
      return null;
    }
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol === 'https:') {
    return parsed.href;
  }

  if (parsed.protocol === 'blob:') {
    if (!resolvedOrigin || parsed.origin === 'null') return null;
    try {
      return parsed.origin === new URL(resolvedOrigin).origin ? parsed.href : null;
    } catch {
      return null;
    }
  }

  return null;
}
