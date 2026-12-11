/**
 * Pending nest invite carried across the auth pages (/invite → /login or /register → /invite).
 *
 * The e-mail invite token is a secret: it is kept only in `sessionStorage` (this tab, this session),
 * never put back in a URL, and never logged. Pages that receive it in the address bar move it here
 * and drop it from the URL right away (see `withoutParams`).
 */

export const PENDING_INVITE_TOKEN_KEY = 'pending_invite_token';
export const PENDING_INVITE_CODE_KEY = 'pending_invite_code';

function safeSession(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

export function getPendingInviteToken(): string | null {
  return safeSession()?.getItem(PENDING_INVITE_TOKEN_KEY) || null;
}

export function setPendingInviteToken(token: string): void {
  const value = token.trim();
  if (value) safeSession()?.setItem(PENDING_INVITE_TOKEN_KEY, value);
}

export function clearPendingInviteToken(): void {
  safeSession()?.removeItem(PENDING_INVITE_TOKEN_KEY);
}

export function getPendingInviteCode(): string | null {
  return safeSession()?.getItem(PENDING_INVITE_CODE_KEY) || null;
}

export function setPendingInviteCode(code: string): void {
  const value = code.trim();
  if (value) safeSession()?.setItem(PENDING_INVITE_CODE_KEY, value);
}

export function clearPendingInviteCode(): void {
  safeSession()?.removeItem(PENDING_INVITE_CODE_KEY);
}

/** Drops any pending invite (token and code). Called on logout and session expiry. */
export function clearPendingInvite(): void {
  clearPendingInviteToken();
  clearPendingInviteCode();
}

/** Returns `search` without the given query parameters, as `?a=b` or `''` (for `navigate(..., { replace: true })`). */
export function withoutParams(search: string, keys: string[]): string {
  const params = new URLSearchParams(search);
  keys.forEach((key) => params.delete(key));
  const next = params.toString();
  return next ? `?${next}` : '';
}

export type InviteErrorKind =
  /** Already in the nest: nothing left to do with this invite. */
  | 'already_member'
  /** Signed in with an account whose e-mail is not the invited one; the invite stays valid. */
  | 'recipient_mismatch'
  /** The account's e-mail is not verified yet (Fase 4); the invite stays valid. */
  | 'email_not_verified'
  /** 429 or the per-user JoinByCode lock: try again later. */
  | 'rate_limited'
  /** Unknown, used, revoked or expired invite / unknown code: definitive. */
  | 'invalid'
  /** Network, timeout, 5xx or anything unexpected: the invite may still be valid. */
  | 'transient';

const ALREADY_MEMBER_CODES = new Set(['Nest_UserAlreadyMember', 'User_AlreadyInNest']);
const INVALID_CODES = new Set([
  'NestInvite_NotFoundInvite',
  'NestInvite_Expired',
  'NestInvite_NotPending',
  'NestInvite_InvalidData',
]);

/** Classifies an accept/join failure by its API error code (and HTTP status), never by message text. */
export function classifyInviteError(error: unknown): InviteErrorKind {
  const obj = (error && typeof error === 'object' ? error : {}) as { code?: unknown; status?: unknown };
  const code = typeof obj.code === 'string' ? obj.code : undefined;
  const status = typeof obj.status === 'number' ? obj.status : undefined;

  if (code && ALREADY_MEMBER_CODES.has(code)) return 'already_member';
  if (code === 'NestInvite_RecipientMismatch') return 'recipient_mismatch';
  if (code === 'Nest_InviteRequiresVerifiedEmail' || code === 'User_EmailVerificationRequired') {
    return 'email_not_verified';
  }
  if (code === 'Nest_JoinAttemptsExceeded' || status === 429) return 'rate_limited';
  if (code && INVALID_CODES.has(code)) return 'invalid';
  // Any other 400/404 with an API code (e.g. an unknown nest code) is a definitive refusal.
  // 401/403 are session problems, not a verdict on the invite.
  if (code && (status === 400 || status === 404)) return 'invalid';
  return 'transient';
}
