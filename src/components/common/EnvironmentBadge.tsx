import { Badge } from '@/components/ui';
import { useTranslation } from '@/hooks/useTranslation';
import { cn } from '@/lib/utils';
import {
  type AppEnvironment,
  ENVIRONMENT,
  normalizeEnvironmentName,
} from '@/services/api/config';

export interface EnvironmentBadgeProps {
  /** Ambiente específico a exibir; por padrão usa o ambiente do front (`ENVIRONMENT`). */
  environment?: string;
  /** Quando `false` (padrão), não renderiza nada em produção para não poluir a interface. */
  showInProduction?: boolean;
  /** Usa rótulo curto (`Dev` em vez de `Desenvolvimento`) para espaços compactos. */
  compact?: boolean;
  className?: string;
}

const ENV_STYLES: Record<
  AppEnvironment,
  { variant: 'success' | 'warning' | 'neutral'; dotClass: string }
> = {
  production: {
    variant: 'success',
    dotClass: 'bg-emerald-500',
  },
  staging: {
    variant: 'warning',
    dotClass: 'bg-honey-500',
  },
  development: {
    variant: 'neutral',
    dotClass: 'bg-muted-foreground',
  },
};

export function EnvironmentBadge({
  environment,
  showInProduction = false,
  compact = false,
  className,
}: EnvironmentBadgeProps) {
  const { t } = useTranslation();

  const resolved: AppEnvironment | null =
    environment !== undefined ? normalizeEnvironmentName(environment) : ENVIRONMENT;

  const fallbackRaw = environment?.trim();

  if (resolved === 'production' && !showInProduction) {
    return null;
  }

  if (!resolved && !fallbackRaw) {
    return null;
  }

  const label = resolved
    ? resolved === 'development' && compact
      ? t('environment.developmentShort')
      : t(`environment.${resolved}`)
    : fallbackRaw!;

  const hint = resolved
    ? t(`environment.${resolved}Hint`)
    : t('environment.badgeTitle', { env: fallbackRaw! });

  const style = resolved ? ENV_STYLES[resolved] : ENV_STYLES.development;

  return (
    <Badge
      variant={style.variant}
      title={hint}
      aria-label={hint}
      className={cn(
        'gap-1.5 rounded-md px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider shrink-0',
        className
      )}
    >
      <span className={cn('size-1.5 rounded-full shrink-0', style.dotClass)} aria-hidden="true" />
      <span>{label}</span>
    </Badge>
  );
}

export default EnvironmentBadge;
