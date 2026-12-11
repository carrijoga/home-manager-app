import { MailWarning, RefreshCw } from 'lucide-react';
import { useState } from 'react';

import { Button } from '@/components/ui/button';
import { useTranslation } from '@/hooks/useTranslation';
import { cn } from '@/lib/utils';
import * as authService from '@/services/authService';

interface EmailVerificationNoticeProps {
  message?: string;
  onRetry?: () => void | Promise<void>;
  className?: string;
}

/**
 * Aviso reutilizável para operações bloqueadas por HTTP 403 `User_EmailVerificationRequired`.
 * Oferece reenvio direto do link de confirmação usando o fluxo oficial (`POST /api/auth/email/resend`)
 * e, opcionalmente, um botão para tentar novamente após confirmar o e-mail.
 */
export function EmailVerificationNotice({
  message,
  onRetry,
  className,
}: EmailVerificationNoticeProps) {
  const { t } = useTranslation();
  const [resendState, setResendState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle');
  const [resendError, setResendError] = useState('');
  const [retrying, setRetrying] = useState(false);

  const handleResend = async () => {
    setResendState('sending');
    setResendError('');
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

  const handleRetry = async () => {
    if (!onRetry) return;
    setRetrying(true);
    try {
      await onRetry();
    } finally {
      setRetrying(false);
    }
  };

  return (
    <div
      role="alert"
      className={cn(
        'rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-left space-y-3',
        className
      )}
    >
      <div className="flex items-start gap-3">
        <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-600 dark:text-amber-400">
          <MailWarning className="size-4" aria-hidden="true" />
        </div>
        <div className="space-y-1 min-w-0">
          <p className="text-xs font-semibold text-foreground">
            {t('auth.emailNotVerifiedTitle')}
          </p>
          <p className="text-xs text-muted-foreground leading-relaxed">
            {message || t('auth.emailVerificationRequiredNestDescription')}
          </p>
          {resendState === 'sent' && (
            <p role="status" className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
              {t('auth.verificationResent')}
            </p>
          )}
          {resendState === 'error' && (
            <p className="text-xs font-medium text-destructive">{resendError}</p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="h-8 rounded-lg text-xs"
          onClick={handleResend}
          disabled={resendState === 'sending' || resendState === 'sent'}
        >
          {resendState === 'sending'
            ? t('auth.resendingVerification')
            : t('auth.resendVerification')}
        </Button>
        {onRetry && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-8 rounded-lg text-xs"
            onClick={handleRetry}
            disabled={retrying}
          >
            {retrying && <RefreshCw className="mr-1.5 size-3 animate-spin" aria-hidden="true" />}
            {t('auth.emailVerificationRetryAction')}
          </Button>
        )}
      </div>
    </div>
  );
}
