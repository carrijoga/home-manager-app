import { CheckCircle2, Loader2, XCircle } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import Logo from '@/components/common/Logo';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { useApp } from '@/contexts/AppContext';
import { useTranslation } from '@/hooks/useTranslation';
import { clearCapturedUrlToken, getCapturedUrlToken, readQueryParam, stripQueryParams } from '@/lib/urlSecrets';
import { isDefinitiveEmailVerificationError, verifyEmail } from '@/services/authService';
import { resolveErrorMessage } from '@/utils/errorUtils';

type Status = 'loading' | 'success' | 'error' | 'missing';

/**
 * `/verify-email?token=…` — link enviado por e-mail. O token é de uso único: sai da barra de endereço
 * antes da pintura e é enviado uma única vez no corpo de `POST /api/auth/email/verify`.
 */
export default function VerifyEmail() {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const { user, loadUserProfile } = useApp();
  const [token] = useState<string | null>(
    () => getCapturedUrlToken() ?? readQueryParam('token')
  );
  const [status, setStatus] = useState<Status>(() => (token ? 'loading' : 'missing'));
  const [errorMessage, setErrorMessage] = useState('');
  // StrictMode executa efeitos duas vezes: o token é de uso único, então só uma chamada.
  const submitted = useRef(false);

  useLayoutEffect(() => {
    stripQueryParams(['token']);
  }, []);

  useEffect(() => {
    if (!token || submitted.current) return;
    submitted.current = true;
    verifyEmail(token)
      .then(() => {
        clearCapturedUrlToken();
        setStatus('success');
      })
      .catch((err) => {
        if (isDefinitiveEmailVerificationError(err)) {
          clearCapturedUrlToken();
        }
        setErrorMessage(resolveErrorMessage(err, t('auth.verifyEmailErrorTitle')));
        setStatus('error');
      });
  }, [token, t]);

  // Logado nesta aba: atualiza `emailVerified` do usuário — também quando a sessão só é restaurada
  // depois da confirmação (o usuário "chega" após o sucesso). Uma vez por usuário.
  const reloadedFor = useRef<string | null>(null);
  const userId = user?.id ?? null;
  useEffect(() => {
    if (status !== 'success' || !userId || reloadedFor.current === userId) return;
    reloadedFor.current = userId;
    loadUserProfile().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, userId]);

  const goNext = () => navigate(user ? '/dashboard' : '/login', { replace: true });
  const nextLabel = user ? t('auth.goToDashboard') : t('auth.goToLogin');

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
            <h1 className="text-xl font-semibold text-foreground">
              {t('auth.verifyEmailProcessingTitle')}
            </h1>
          </div>
        )}

        {status === 'success' && (
          <div className="space-y-6">
            <CheckCircle2 className="mx-auto size-14 text-emerald-500" aria-hidden="true" />
            <div className="space-y-2">
              <h1 className="text-2xl font-bold text-foreground">
                {t('auth.verifyEmailSuccessTitle')}
              </h1>
              <p className="text-sm text-muted-foreground">
                {t('auth.verifyEmailSuccessDescription')}
              </p>
            </div>
            <Button onClick={goNext} className="h-11 w-full font-semibold">
              {nextLabel}
            </Button>
          </div>
        )}

        {(status === 'error' || status === 'missing') && (
          <div className="space-y-6" role="alert">
            <XCircle className="mx-auto size-14 text-destructive" aria-hidden="true" />
            <div className="space-y-2">
              <h1 className="text-2xl font-bold text-foreground">
                {t('auth.verifyEmailErrorTitle')}
              </h1>
              <p className="text-sm text-muted-foreground">
                {status === 'missing' ? t('auth.verifyEmailInvalidLink') : errorMessage}
              </p>
              <p className="text-xs text-muted-foreground">{t('auth.verifyEmailRequestNew')}</p>
            </div>
            <Button onClick={goNext} variant="outline" className="h-11 w-full">
              {nextLabel}
            </Button>
          </div>
        )}
      </Card>
    </div>
  );
}
