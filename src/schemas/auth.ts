import { z } from 'zod';

import { getCurrentLanguage, getErrorMessageByCode } from '@/i18n';

/**
 * Política de senha do servidor (NIST SP 800-63B): 15–128 caracteres para novas senhas
 * (cadastro, redefinição e troca), sem regras de composição. O login NÃO impõe tamanho mínimo
 * para manter acesso de contas anteriores à política.
 * O servidor também recusa senhas comuns e senhas iguais ao e-mail/username (`Password_*`);
 * isso não é replicado aqui — o erro da API é traduzido por código.
 */
export const PASSWORD_MIN_LENGTH = 15;
export const PASSWORD_MAX_LENGTH = 128;
export const PasswordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, {
    error: () =>
      getErrorMessageByCode('Password_TooShort', getCurrentLanguage()) ??
      `A senha deve ter pelo menos ${PASSWORD_MIN_LENGTH} caracteres`,
  })
  .max(PASSWORD_MAX_LENGTH, {
    error: () =>
      getErrorMessageByCode('Password_TooLong', getCurrentLanguage()) ??
      `A senha deve ter no máximo ${PASSWORD_MAX_LENGTH} caracteres`,
  });

export const RegisterRequestSchema = z.object({
  firstName: z.string().trim().min(1, 'Nome é obrigatório').max(100, 'Nome muito longo'),
  lastName: z.string().trim().min(1, 'Sobrenome é obrigatório').max(100, 'Sobrenome muito longo'),
  email: z.string().trim().email('E-mail inválido').max(254, 'E-mail muito longo'),
  username: z
    .string()
    .trim()
    .min(3, 'Username deve ter pelo menos 3 caracteres')
    .max(100, 'Username muito longo'),
  password: PasswordSchema,
  locale: z.number().int().optional(),
  turnstileToken: z.string().optional(),
});
export type RegisterRequest = z.infer<typeof RegisterRequestSchema>;

export const LoginRequestSchema = z.object({
  usernameOrEmail: z.string().min(1, 'Usuário ou e-mail é obrigatório'),
  password: z.string().min(1, 'Senha é obrigatória'),
  turnstileToken: z.string().optional(),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

/**
 * Resposta de `POST /api/auth/login` e `POST /api/auth/refresh`. O refresh token nunca vem no corpo
 * (só no cookie HttpOnly); um `refreshToken` legado no corpo é ignorado (o objeto não é estrito).
 */
export const AuthTokenResponseSchema = z.object({
  accessToken: z.string().min(1),
  accessTokenExpiresAtUtc: z.string().optional(),
});
export type AuthTokenResponse = z.infer<typeof AuthTokenResponseSchema>;

export const RequestPasswordRecoverySchema = z.object({
  userEmail: z.string().email('E-mail inválido'),
  turnstileToken: z.string().optional(),
});
export type RequestPasswordRecovery = z.infer<typeof RequestPasswordRecoverySchema>;

export const ResetPasswordRequestSchema = z.object({
  token: z.string().min(1, 'Token é obrigatório'),
  newPassword: PasswordSchema,
});
export type ResetPasswordRequest = z.infer<typeof ResetPasswordRequestSchema>;

/** `GET /api/auth/providers` (anônimo): quais provedores externos estão habilitados no ambiente. */
export const AuthProvidersResponseSchema = z.object({
  google: z.boolean(),
});
export type AuthProvidersResponse = z.infer<typeof AuthProvidersResponseSchema>;

/** `POST /api/auth/email/verify` (anônimo). */
export const VerifyEmailRequestSchema = z.object({
  token: z.string().min(1),
});
export type VerifyEmailRequest = z.infer<typeof VerifyEmailRequestSchema>;

