import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';

import Logo from '@/components/common/Logo';
import { Card } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';
import { useApp } from '@/contexts/AppContext';
import { useTranslation } from '@/hooks/useTranslation';
import { getPendingInviteCode, getPendingInviteToken } from '@/lib/pendingInvite';
import { toSafeLocalPath } from '@/lib/safeRedirect';
import { readQueryParam, stripQueryParams } from '@/lib/urlSecrets';
import { completeGoogleLogin } from '@/services/authService';

/**
 * Volta do login com Google conduzido pelo backend (`GET /api/auth/google/callback` → 302 para cá).
 * Nenhum token vem na URL: o backend já emitiu o cookie HttpOnly de refresh, então a sessão é obtida
 * por `POST /api/auth/refresh`. Falhas do backend vão direto para `/login?authError=<código>`.
 */
export const GoogleCallback = () => {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const { loadUserProfile, clearUser } = useApp();
  const [status, setStatus] = useState<'loading' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState<string>('');
  // Lido uma vez e já validado: só caminho local, senão /dashboard.
  const [returnUrl] = useState(() => toSafeLocalPath(readQueryParam('returnUrl')));
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    stripQueryParams(['returnUrl']);

    const handleCallback = async () => {
      try {
        await completeGoogleLogin();
        await loadUserProfile();
        toast.success(t('auth.googleCallbackSuccess'));
        const pendingInviteCode = getPendingInviteCode();
        if (pendingInviteCode) {
          navigate(`/invite?code=${encodeURIComponent(pendingInviteCode)}`, { replace: true });
          return;
        }
        if (getPendingInviteToken()) {
          // /invite reads the token from sessionStorage; it never goes back into the URL.
          navigate('/invite', { replace: true });
          return;
        }
        navigate(returnUrl, { replace: true });
      } catch (err) {
        // Sessão parcial (refresh ok, perfil falhou) não pode sobrar: zera tudo antes de voltar ao
        // login. O convite pendente aberto nesta aba continua (a pessoa vai tentar entrar de novo).
        clearUser({ keepPendingInvite: true });
        const message =
          err instanceof Error && err.message ? err.message : t('auth.googleErrorFallback');
        setStatus('error');
        setErrorMessage(message);
        toast.error(message);
        setTimeout(() => navigate('/login', { replace: true }), 3000);
      }
    };

    handleCallback();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigate, loadUserProfile, returnUrl, t]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-indigo-50 via-purple-50 to-cyan-50 p-4 dark:from-gray-900 dark:via-gray-800 dark:to-gray-900">
      <Card className="w-full max-w-md border border-white/20 bg-white/90 p-8 shadow-xl backdrop-blur-lg dark:bg-gray-900/80 sm:p-12">
        <div className="flex w-full flex-col items-center space-y-6">
          <div className="flex h-20 w-20 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-100 via-purple-100 to-cyan-100 dark:from-gray-800 dark:via-gray-700 dark:to-gray-800 sm:h-24 sm:w-24">
            <Logo size="large" showText={false} />
          </div>

          {status === 'loading' ? (
            <>
              <div className="flex flex-col items-center gap-4">
                <Spinner className="h-12 w-12 text-indigo-600" />
                <h2 className="text-xl font-semibold text-gray-900 dark:text-gray-100">
                  {t('auth.googleCallbackTitle')}
                </h2>
                <p className="text-center text-sm text-gray-600 dark:text-gray-400">
                  {t('auth.googleCallbackSubtitle')}
                </p>
              </div>
            </>
          ) : (
            <>
              <div className="flex flex-col items-center gap-4">
                <div className="flex h-16 w-16 items-center justify-center rounded-full bg-red-100 dark:bg-red-900/20">
                  <svg
                    className="h-8 w-8 text-red-600 dark:text-red-400"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={2}
                      d="M6 18L18 6M6 6l12 12"
                    />
                  </svg>
                </div>
                <h2 className="text-xl font-semibold text-gray-900 dark:text-gray-100">
                  {t('auth.googleCallbackErrorTitle')}
                </h2>
                <p className="text-center text-sm text-gray-600 dark:text-gray-400">
                  {errorMessage}
                </p>
                <p className="text-xs text-muted-foreground">{t('auth.redirectingToLogin')}</p>
              </div>
            </>
          )}
        </div>
      </Card>
    </div>
  );
};

export default GoogleCallback;
