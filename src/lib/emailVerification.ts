/**
 * Classificação de erros 403 ligados à exigência de e-mail verificado (Fase 4/5).
 *
 * A API retorna HTTP 403 com:
 * - `User_EmailVerificationRequired`: criar ninho, entrar por código, ler/regenerar código do
 *   ninho, convidar por e-mail e reenviar convite;
 * - `Nest_InviteRequiresVerifiedEmail`: aceitar convite por e-mail.
 *
 * Esses 403 são regras de negócio, nunca expiração de sessão ou logout.
 */

export const EMAIL_VERIFICATION_REQUIRED_CODES = new Set([
  'User_EmailVerificationRequired',
  'Nest_InviteRequiresVerifiedEmail',
]);

export function isEmailVerificationRequiredError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = (error as { code?: unknown }).code;
  return typeof code === 'string' && EMAIL_VERIFICATION_REQUIRED_CODES.has(code);
}
