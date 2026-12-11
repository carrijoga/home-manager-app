import { CheckCircle2, Clock, KeyRound, Loader2, MailWarning, UserCheck, UserPlus, XCircle } from 'lucide-react';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';

import Logo from '@/components/common/Logo';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { useApp } from '@/contexts/AppContext';
import { useTranslation } from '@/hooks/useTranslation';
import {
  classifyInviteError,
  clearPendingInviteCode,
  clearPendingInviteToken,
  getPendingInviteToken,
  setPendingInviteCode,
  setPendingInviteToken,
  withoutParams,
} from '@/lib/pendingInvite';
import * as authService from '@/services/authService';
import * as nestService from '@/services/nestService';
import { resolveErrorMessage } from '@/utils/errorUtils';

type Status =
  | 'loading'
  | 'unauthenticated'
  | 'success'
  | 'already_member'
  | 'recipient_mismatch'
  | 'email_not_verified'
  | 'rate_limited'
  | 'error'
  | 'input_code';

export default function InviteAccept() {
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const { user, sessionChecked, refreshNests, clearUser } = useApp();
  const [status, setStatus] = useState<Status>('loading');
  const [errorMessage, setErrorMessage] = useState('');
  const [manualCode, setManualCode] = useState('');
  const [submittingCode, setSubmittingCode] = useState(false);
  // A failed e-mail invite that may still be valid (network, timeout, 5xx): offer "retry" instead of
  // "try another code".
  const [retryableToken, setRetryableToken] = useState<string | null>(null);
  const [retryableCode, setRetryableCode] = useState<string | null>(null);
  const [resendState, setResendState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [resendError, setResendError] = useState('');
  const attempted = useRef(false);

  const codeParam = searchParams.get('code');
  // The e-mail invite token is read once: from the link (`?token=`) or, after login/register, from
  // sessionStorage. It is never put back in a URL. A `?code=` link is a code invite: any token is
  // ignored and dropped.
  const [inviteToken] = useState<string | null>(() =>
    searchParams.get('code') ? null : searchParams.get('token') || getPendingInviteToken()
  );

  // Move the token out of the address bar (history and Referer) as soon as it has been read — before
  // paint. main.tsx (captureUrlSecrets) normally already did it before React loaded; this is the
  // fallback for in-app navigations to /invite?token=.
  useLayoutEffect(() => {
    const params = new URLSearchParams(location.search);
    const urlToken = params.get('token');
    if (!urlToken) return;
    if (params.get('code')) clearPendingInviteToken();
    else setPendingInviteToken(urlToken);
    navigate({ pathname: location.pathname, search: withoutParams(location.search, ['token']) }, {
      replace: true,
    });
  }, [location.pathname, location.search, navigate]);

  const processInvite = useCallback(
    async (token: string | null, inviteCode: string | null) => {
      setStatus('loading');
      setErrorMessage('');
      setRetryableToken(null);
      setRetryableCode(inviteCode);

      const clearPending = () => {
        if (inviteCode) clearPendingInviteCode();
        if (token) clearPendingInviteToken();
      };

      try {
        if (inviteCode) {
          await nestService.joinNestByCode(inviteCode);
        } else if (token) {
          await nestService.acceptInvite(token);
        }
        clearPending();
        await refreshNests();
        setStatus('success');
        setTimeout(() => navigate('/dashboard', { replace: true }), 2500);
      } catch (err) {
        const kind = classifyInviteError(err);
        switch (kind) {
          case 'already_member':
            clearPending();
            setStatus('already_member');
            return;
          case 'recipient_mismatch':
            // Kept: the invite is still valid for the invited e-mail's account.
            setStatus('recipient_mismatch');
            return;
          case 'email_not_verified':
            // Kept: the invite is not consumed; accept again after confirming the e-mail.
            setResendState('idle');
            setStatus('email_not_verified');
            return;
          case 'rate_limited':
            setStatus('rate_limited');
            return;
          case 'invalid':
            clearPending();
            setErrorMessage(resolveErrorMessage(err, t('inviteAccept.genericError')));
            setStatus('error');
            return;
          default:
            setErrorMessage(resolveErrorMessage(err, t('inviteAccept.genericError')));
            if (token && !inviteCode) setRetryableToken(token);
            setStatus('error');
        }
      }
    },
    [refreshNests, navigate, t]
  );

  useEffect(() => {
    if (!sessionChecked) return;
    if (attempted.current) return;

    if (!inviteToken && !codeParam) {
      attempted.current = true;
      setStatus('input_code');
      return;
    }

    if (codeParam) {
      setPendingInviteCode(codeParam);
      clearPendingInviteToken();
    } else if (inviteToken) {
      setPendingInviteToken(inviteToken);
    }

    if (!user) {
      attempted.current = true;
      setStatus('unauthenticated');
      return;
    }

    attempted.current = true;
    processInvite(codeParam ? null : inviteToken, codeParam);
  }, [inviteToken, codeParam, user, sessionChecked, processInvite]);

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = manualCode.trim();
    if (!cleanCode) return;

    if (!user) {
      setPendingInviteCode(cleanCode);
      navigate(`/login?inviteCode=${encodeURIComponent(cleanCode)}`);
      return;
    }

    setSubmittingCode(true);
    await processInvite(null, cleanCode);
    setSubmittingCode(false);
  };

  // The token stays in sessionStorage; only the (non-secret) short code may travel in the URL.
  const authTarget = (path: '/login' | '/register') =>
    codeParam ? `${path}?inviteCode=${encodeURIComponent(codeParam)}` : path;

  const handleResendVerification = async () => {
    setResendState('sending');
    try {
      await authService.resendVerificationEmail();
      setResendState('sent');
    } catch (err) {
      setResendError(
        authService.resendVerificationErrorMessage(err, t('auth.verificationResendError'))
      );
      setResendState('error');
    }
  };

  const handleSwitchAccount = async () => {
    try {
      await authService.logout();
    } finally {
      clearUser();
      // Logout drops any pending invite; this is the one path that keeps it on purpose, so the
      // invited account can accept it right after signing in.
      if (inviteToken) setPendingInviteToken(inviteToken);
      navigate('/login', { replace: true });
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4">
      <Card className="w-full max-w-md border-border bg-card p-8 text-center shadow-xl sm:p-10">
        <div className="mb-6 flex justify-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-muted">
            <Logo size="default" showText={false} />
          </div>
        </div>

        {status === 'loading' && (
          <div className="space-y-4" role="status" aria-live="polite">
            <Loader2 className="mx-auto size-10 animate-spin text-primary" aria-hidden="true" />
            <div>
              <h1 className="text-xl font-semibold text-foreground">
                {t('inviteAccept.processingTitle')}
              </h1>
              <p className="mt-1 text-sm text-muted-foreground">
                {t('inviteAccept.processingSubtitle')}
              </p>
            </div>
          </div>
        )}

        {status === 'input_code' && (
          <div className="space-y-6">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-primary/10 text-primary">
              <KeyRound className="size-7" aria-hidden="true" />
            </div>

            <div className="space-y-2">
              <h1 className="text-2xl font-bold text-foreground">{t('inviteAccept.enterTitle')}</h1>
              <p className="text-sm text-muted-foreground">{t('inviteAccept.enterDescription')}</p>
            </div>

            <form onSubmit={handleManualSubmit} className="space-y-3 pt-2">
              <Input
                type="text"
                placeholder={t('inviteAccept.codePlaceholder')}
                aria-label={t('inviteAccept.enterTitle')}
                value={manualCode}
                onChange={(e) => setManualCode(e.target.value.toUpperCase())}
                className="h-12 text-center text-lg uppercase tracking-widest font-mono border-border/60"
                maxLength={20}
                required
              />

              <Button
                type="submit"
                disabled={submittingCode || !manualCode.trim()}
                className="h-11 w-full font-semibold"
              >
                {submittingCode ? (
                  <Loader2 className="size-5 animate-spin" aria-hidden="true" />
                ) : (
                  t('inviteAccept.acceptButton')
                )}
              </Button>

              <Button
                type="button"
                variant="outline"
                onClick={() => navigate('/dashboard')}
                className="h-11 w-full"
              >
                {t('inviteAccept.backHome')}
              </Button>
            </form>
          </div>
        )}

        {status === 'unauthenticated' && (
          <div className="space-y-6">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-primary/10 text-primary">
              <UserPlus className="size-7" aria-hidden="true" />
            </div>

            <div className="space-y-2">
              <h1 className="text-2xl font-bold text-foreground">{t('inviteAccept.invitedTitle')}</h1>
              <p className="text-sm text-muted-foreground">{t('inviteAccept.invitedDescription')}</p>
            </div>

            <div className="space-y-3 pt-2">
              <Button
                onClick={() => navigate(authTarget('/register'))}
                className="h-11 w-full font-semibold"
              >
                {t('inviteAccept.createAccount')}
              </Button>

              <Button
                variant="outline"
                onClick={() => navigate(authTarget('/login'))}
                className="h-11 w-full"
              >
                {t('inviteAccept.haveAccount')}
              </Button>
            </div>
          </div>
        )}

        {status === 'success' && (
          <div className="space-y-4" role="status" aria-live="polite">
            <CheckCircle2 className="mx-auto size-14 text-green-500" aria-hidden="true" />
            <div>
              <h1 className="text-2xl font-bold text-foreground">{t('inviteAccept.successTitle')}</h1>
              <p className="mt-2 text-sm text-muted-foreground">
                {t('inviteAccept.successDescription')}
              </p>
            </div>
          </div>
        )}

        {status === 'already_member' && (
          <div className="space-y-6">
            <UserCheck className="mx-auto size-14 text-primary" aria-hidden="true" />
            <div className="space-y-2">
              <h1 className="text-2xl font-bold text-foreground">
                {t('inviteAccept.alreadyMemberTitle')}
              </h1>
              <p className="text-sm text-muted-foreground">
                {t('inviteAccept.alreadyMemberDescription')}
              </p>
            </div>
            <Button
              onClick={() => navigate('/dashboard', { replace: true })}
              className="h-11 w-full font-semibold"
            >
              {t('inviteAccept.goToDashboard')}
            </Button>
          </div>
        )}

        {status === 'recipient_mismatch' && (
          <div className="space-y-6">
            <MailWarning className="mx-auto size-14 text-amber-500" aria-hidden="true" />
            <div className="space-y-2">
              <h1 className="text-2xl font-bold text-foreground">
                {t('inviteAccept.recipientMismatchTitle')}
              </h1>
              <p className="text-sm text-muted-foreground">
                {t('inviteAccept.recipientMismatchDescription')}
              </p>
            </div>
            <div className="space-y-2">
              <Button onClick={handleSwitchAccount} className="h-11 w-full font-semibold">
                {t('inviteAccept.switchAccount')}
              </Button>
              <Button
                onClick={() => navigate('/dashboard', { replace: true })}
                variant="outline"
                className="h-11 w-full"
              >
                {t('inviteAccept.goHome')}
              </Button>
            </div>
          </div>
        )}

        {status === 'email_not_verified' && (
          <div className="space-y-6">
            <MailWarning className="mx-auto size-14 text-amber-500" aria-hidden="true" />
            <div className="space-y-2">
              <h1 className="text-2xl font-bold text-foreground">
                {t('inviteAccept.verifyEmailRequiredTitle')}
              </h1>
              <p className="text-sm text-muted-foreground">
                {t('inviteAccept.verifyEmailRequiredDescription')}
              </p>
              {resendState === 'sent' && (
                <p role="status" className="text-sm font-medium text-emerald-600">
                  {t('auth.verificationResent')}
                </p>
              )}
              {resendState === 'error' && (
                <p role="alert" className="text-sm font-medium text-destructive">
                  {resendError}
                </p>
              )}
            </div>
            <div className="space-y-2">
              <Button
                onClick={handleResendVerification}
                disabled={resendState === 'sending' || resendState === 'sent'}
                className="h-11 w-full font-semibold"
              >
                {resendState === 'sending'
                  ? t('auth.resendingVerification')
                  : t('auth.resendVerification')}
              </Button>
              {(inviteToken || retryableCode) && (
                <Button
                  onClick={() =>
                    processInvite(retryableCode ? null : inviteToken, retryableCode)
                  }
                  variant="outline"
                  className="h-11 w-full"
                >
                  {t('inviteAccept.retry')}
                </Button>
              )}
              <Button
                onClick={() => navigate('/dashboard', { replace: true })}
                variant="ghost"
                className="h-11 w-full"
              >
                {t('inviteAccept.goHome')}
              </Button>
            </div>
          </div>
        )}

        {status === 'rate_limited' && (
          <div className="space-y-6">
            <Clock className="mx-auto size-14 text-amber-500" aria-hidden="true" />
            <div className="space-y-2">
              <h1 className="text-2xl font-bold text-foreground">
                {t('inviteAccept.tooManyAttemptsTitle')}
              </h1>
              <p className="text-sm text-muted-foreground">{t('inviteAccept.tooManyAttempts')}</p>
            </div>
            <Button
              onClick={() => navigate('/dashboard', { replace: true })}
              variant="outline"
              className="h-11 w-full"
            >
              {t('inviteAccept.goHome')}
            </Button>
          </div>
        )}

        {status === 'error' && (
          <div className="space-y-6">
            <XCircle className="mx-auto size-14 text-destructive" aria-hidden="true" />
            <div className="space-y-2">
              <h1 className="text-2xl font-bold text-foreground">{t('inviteAccept.errorTitle')}</h1>
              <p className="text-sm text-muted-foreground">{errorMessage}</p>
            </div>
            <div className="space-y-2">
              {retryableToken ? (
                <Button
                  onClick={() => processInvite(retryableToken, null)}
                  className="h-11 w-full font-semibold"
                >
                  {t('inviteAccept.retry')}
                </Button>
              ) : (
                <Button
                  onClick={() => setStatus('input_code')}
                  className="h-11 w-full font-semibold"
                >
                  {t('inviteAccept.tryAnotherCode')}
                </Button>
              )}
              <Button
                onClick={() => navigate('/dashboard', { replace: true })}
                variant="outline"
                className="h-11 w-full"
              >
                {t('inviteAccept.goHome')}
              </Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
