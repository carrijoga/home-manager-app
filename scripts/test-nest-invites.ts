import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  classifyInviteError,
  clearPendingInvite,
  getPendingInviteCode,
  getPendingInviteToken,
  setPendingInviteCode,
  setPendingInviteToken,
  withoutParams,
} from '@/lib/pendingInvite';
import { InviteStatus } from '@/schemas/enums';
import { AcceptNestInviteRequestSchema, NestInviteListSchema, NestInviteSchema } from '@/schemas/nest';
import { ENDPOINTS } from '@/services/api/endpoints';

// nestService itself reads `import.meta.env` through api/config at load time, which tsx does not
// provide, so the accept call is checked through its building blocks plus a source assertion.

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TOKEN = 'abcDEF123_-abcDEF123_-abcDEF123_-abcDEF1234';

let failures = 0;
function check(name: string, fn: () => void) {
  try {
    fn();
    console.log(`[PASS] ${name}`);
  } catch (err) {
    failures++;
    console.error(`[FAIL] ${name}`, err);
  }
}

check('accept endpoint is the fixed body route (no token in the path)', () => {
  assert.equal(ENDPOINTS.nests.acceptInvite, '/api/nests/invites/accept');
  assert.equal(typeof ENDPOINTS.nests.acceptInvite, 'string');
  assert.ok(!JSON.stringify(ENDPOINTS).includes('accept-invite'), 'deprecated route still referenced');
});

check('revoke endpoint', () => {
  assert.equal(
    ENDPOINTS.nests.revokeInvite('11111111-1111-1111-1111-111111111111'),
    '/api/nests/invites/11111111-1111-1111-1111-111111111111/revoke'
  );
});

check('accept body is { token } and rejects empty tokens', () => {
  const ok = AcceptNestInviteRequestSchema.safeParse({ token: TOKEN });
  assert.ok(ok.success);
  assert.deepEqual(ok.data, { token: TOKEN });
  assert.equal(AcceptNestInviteRequestSchema.safeParse({ token: '' }).success, false);
});

check('nestService.acceptInvite posts the parsed body to the body route', () => {
  const src = fs
    .readFileSync(path.join(rootDir, 'src/services/nestService.ts'), 'utf8')
    .replace(/\r\n/g, '\n');
  const fn = src.slice(src.indexOf('export async function acceptInvite'));
  const body = fn.slice(0, fn.indexOf('\n}') + 2);
  assert.match(body, /httpClient\.post<void>\(ENDPOINTS\.nests\.acceptInvite, parsed\.data\)/);
  assert.doesNotMatch(body, /nests\.acceptInvite\(/, 'token must not be put in the URL');
  assert.doesNotMatch(body, /console\./, 'the accept path must not log');
});

check('invite list schema has expiresAtUtc and the effective status', () => {
  const item = {
    nestInviteId: '11111111-1111-1111-1111-111111111111',
    nestId: '22222222-2222-2222-2222-222222222222',
    email: 'ana@example.com',
    role: 3,
    status: InviteStatus.Expired,
    createdAtUtc: '2026-12-01T10:00:00Z',
    expiresAtUtc: '2026-12-08T10:00:00Z',
  };
  assert.ok(NestInviteListSchema.safeParse([item]).success);
  const { expiresAtUtc: _omit, ...withoutExpiry } = item;
  void _omit;
  assert.equal(NestInviteSchema.safeParse(withoutExpiry).success, false);
});

check('InviteStatus mirrors the API enum numbers', () => {
  assert.deepEqual(InviteStatus, { Pending: 1, Accepted: 2, Cancelled: 3, Expired: 4, Rejected: 5 });
});

check('withoutParams drops the token and keeps the rest', () => {
  assert.equal(withoutParams(`?token=${TOKEN}`, ['token']), '');
  assert.equal(withoutParams(`?code=ABC123&token=${TOKEN}`, ['token']), '?code=ABC123');
  assert.equal(withoutParams(`?inviteToken=${TOKEN}&x=1`, ['inviteToken']), '?x=1');
});

check('classifyInviteError uses the code, not the message', () => {
  const e = (code: string | undefined, status: number | undefined, message = 'já already') => ({
    code,
    status,
    message,
  });
  assert.equal(classifyInviteError(e('Nest_UserAlreadyMember', 400)), 'already_member');
  assert.equal(classifyInviteError(e('User_AlreadyInNest', 400)), 'already_member');
  assert.equal(classifyInviteError(e('NestInvite_RecipientMismatch', 400)), 'recipient_mismatch');
  assert.equal(classifyInviteError(e('Nest_JoinAttemptsExceeded', 400)), 'rate_limited');
  assert.equal(classifyInviteError(e(undefined, 429)), 'rate_limited');
  assert.equal(classifyInviteError(e('NestInvite_NotFoundInvite', 400)), 'invalid');
  assert.equal(classifyInviteError(e('Nest_NotFound', 400)), 'invalid');
  // A message that used to trigger the old "já/already" heuristic is no longer "already member".
  assert.equal(classifyInviteError(e(undefined, undefined, 'Você já tentou demais')), 'transient');
  assert.equal(classifyInviteError(e('Auth_InvalidOrExpiredRefreshToken', 401)), 'transient');
  assert.equal(classifyInviteError(e(undefined, 500)), 'transient');
  assert.equal(classifyInviteError(new Error('network')), 'transient');
});

const readSrc = (rel: string) =>
  fs.readFileSync(path.join(rootDir, rel), 'utf8').replace(/\r\n/g, '\n');

const AUTH_PAGES = [
  'src/pages/InviteAccept.tsx',
  'src/pages/Login.tsx',
  'src/pages/Register.tsx',
  'src/pages/GoogleCallback.tsx',
];

check('no page builds a URL carrying token= or inviteToken=', () => {
  for (const rel of AUTH_PAGES) {
    // Code only: comments may mention `?token=` when documenting the flow.
    const src = readSrc(rel)
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/^\s*\/\/.*$/gm, '')
      .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, '');
    // Any template/string literal that writes the parameter into a URL.
    assert.doesNotMatch(src, /[?&](invite)?[tT]oken=\$\{/, `${rel} builds a URL with the token`);
    assert.doesNotMatch(src, /['"`][^'"`\n]*[?&](invite)?[tT]oken=/, `${rel} has a token= URL literal`);
    assert.doesNotMatch(src, /navigate\([^)]*encodeURIComponent\([^)]*[tT]oken/, `${rel} navigates with a token`);
    assert.doesNotMatch(src, /console\.[a-z]+\([^)]*[tT]oken/, `${rel} logs a token`);
  }
});

check('InviteAccept strips ?token= from the address bar with a replace navigation', () => {
  const src = readSrc('src/pages/InviteAccept.tsx');
  assert.match(src, /withoutParams\(location\.search, \['token'\]\)/);
  assert.match(src, /search: withoutParams\(location\.search, \['token'\]\) \},\s*\{\s*replace: true/);
});

check('Login and Register strip a legacy ?inviteToken= from the address bar', () => {
  for (const rel of ['src/pages/Login.tsx', 'src/pages/Register.tsx']) {
    const src = readSrc(rel);
    assert.match(src, /withoutParams\(location\.search, \['inviteToken'\]\) \},\s*\{ replace: true \}/, rel);
    assert.match(src, /setPendingInviteToken\(legacyToken\)/, rel);
  }
});

check('a ?code= invite never stores the token', () => {
  const src = readSrc('src/pages/InviteAccept.tsx');
  assert.match(src, /if \(params\.get\('code'\)\) clearPendingInviteToken\(\);/);
  assert.match(src, /searchParams\.get\('code'\) \? null :/);
});

check('logout and session expiry clear the pending invite keys', () => {
  const lib = readSrc('src/lib/pendingInvite.ts');
  const clearFn = lib.slice(lib.indexOf('export function clearPendingInvite()'));
  assert.match(clearFn.slice(0, clearFn.indexOf('\n}')), /clearPendingInviteToken\(\);\s*clearPendingInviteCode\(\);/);

  // Fase 4: logout/expiry go through resetClientState(), which clears the invite unless called
  // with { keepPendingInvite: true } (only login and the Google callback do that).
  const state = readSrc('src/services/clientState.ts');
  const resetFn = state.slice(state.indexOf('export function resetClientState'));
  assert.match(
    resetFn.slice(0, resetFn.indexOf('\n}')),
    /if \(!options\.keepPendingInvite\) clearPendingInvite\(\);/,
    'resetClientState clears the invite by default'
  );
  // clearUser(options?) forwards its options; every logout call site calls clearUser() with none.
  const clearsInvite = /clearPendingInvite\(\);|resetClientState\((options)?\);/;

  const auth = readSrc('src/services/authService.ts');
  const logout = auth.slice(auth.indexOf('export async function logout'));
  assert.match(logout.slice(0, logout.indexOf('\n}')), clearsInvite, 'authService.logout');
  assert.ok(!/keepPendingInvite/.test(logout.slice(0, logout.indexOf('\n}'))), 'logout must not keep the invite');

  const ctx = readSrc('src/contexts/AppContext.tsx');
  const clearUser = ctx.slice(ctx.indexOf('const clearUser = ('));
  assert.match(clearUser.slice(0, clearUser.indexOf('\n  };')), clearsInvite, 'clearUser');
  const expired = ctx.slice(ctx.indexOf('const handleSessionExpired = () => {'));
  const expiredBody = expired.slice(0, expired.indexOf('\n    };'));
  assert.match(expiredBody, clearsInvite, 'session expiry');
  assert.ok(!/keepPendingInvite/.test(expiredBody), 'session expiry must not keep the invite');
});

check('unverified e-mail keeps the invite and offers resend (Nest_InviteRequiresVerifiedEmail & User_EmailVerificationRequired)', () => {
  assert.equal(
    classifyInviteError({ code: 'Nest_InviteRequiresVerifiedEmail', status: 403 }),
    'email_not_verified'
  );
  assert.equal(
    classifyInviteError({ code: 'User_EmailVerificationRequired', status: 403 }),
    'email_not_verified'
  );
  const src = readSrc('src/pages/InviteAccept.tsx');
  const branch = src.slice(src.indexOf("case 'email_not_verified':"));
  assert.ok(!branch.slice(0, branch.indexOf('return;')).includes('clearPending()'), 'invite must be kept');
  assert.match(src, /authService\.resendVerificationEmail\(\)/);
  assert.match(src, /inviteToken \|\| retryableCode/, 'code invites must also offer retry after verification');
});

check('switch account keeps the invite token on purpose (re-stored after logout)', () => {
  const src = readSrc('src/pages/InviteAccept.tsx');
  const fn = src.slice(src.indexOf('const handleSwitchAccount'));
  const body = fn.slice(0, fn.indexOf('\n  };'));
  assert.ok(body.indexOf('clearUser()') < body.indexOf('setPendingInviteToken(inviteToken)'));
});

check('sessionStorage helpers: logout clears token and code', () => {
  const store = new Map<string, string>();
  const fake = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
  const g = globalThis as unknown as { window?: { sessionStorage: unknown } };
  const previous = g.window;
  g.window = { sessionStorage: fake };
  try {
    setPendingInviteToken(TOKEN);
    setPendingInviteCode('ABC123');
    assert.equal(getPendingInviteToken(), TOKEN);
    clearPendingInvite();
    assert.equal(getPendingInviteToken(), null);
    assert.equal(getPendingInviteCode(), null);
  } finally {
    g.window = previous;
  }
});

if (failures > 0) {
  console.error(`\n${failures} check(s) failed.`);
  process.exit(1);
}
console.log('\nAll nest invite checks passed.');
