/**
 * DatePicker Component
 *
 * Componente de seleção de data com comportamento inteligente:
 * - Se nenhuma data for fornecida, usa a data atual automaticamente
 * - Formato de exibição segue o idioma ativo (pt-BR/es-ES: DD/MM/YYYY · en-US: MM/DD/YYYY)
 * - Permite navegação por teclado
 * - Destaca visualmente a data de hoje
 *
 * @example
 * ```tsx
 * const [date, setDate] = useState<Date>();
 *
 * <DatePicker
 *   value={date}
 *   onChange={setDate}
 *   placeholder="Selecione uma data"
 * />
 * ```
 */

import { format, type Locale } from 'date-fns';
import { enUS, es, ptBR } from 'date-fns/locale';
import { Calendar as CalendarIcon } from 'lucide-react';
import * as React from 'react';

import { Button } from '@/components/ui/button';
import { Calendar } from '@/components/ui/calendar';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useTranslation } from '@/hooks/useTranslation';
import type { SupportedLanguage } from '@/i18n/types';
import { cn } from '@/lib/utils';

const DATE_FNS_LOCALES: Record<SupportedLanguage, Locale> = {
  'pt-BR': ptBR,
  'en-US': enUS,
  'es-ES': es,
};

export interface DatePickerProps {
  /**
   * Data selecionada. Se undefined, usa a data atual ao selecionar.
   */
  value?: Date;

  /**
   * Callback chamado quando a data é alterada.
   */
  onChange?: (date: Date | undefined) => void;

  /**
   * Texto do placeholder quando nenhuma data está selecionada.
   * @default t('common.selectDate') — "Selecione uma data" no idioma ativo
   */
  placeholder?: string;

  /**
   * Se true, o campo fica desabilitado.
   */
  disabled?: boolean;

  /**
   * Classes CSS adicionais para o botão.
   */
  className?: string;

  /**
   * Se true, usa a data atual como valor inicial quando o valor é undefined.
   * @default false
   */
  defaultToToday?: boolean;

  /**
   * Data mínima permitida (datas anteriores ficam desabilitadas).
   */
  fromDate?: Date;
}

export function DatePicker({
  value,
  onChange,
  placeholder,
  disabled = false,
  className,
  defaultToToday = false,
  fromDate,
}: DatePickerProps) {
  const { t, language } = useTranslation();
  const dateFnsLocale = DATE_FNS_LOCALES[language];
  const [open, setOpen] = React.useState(false);

  // Determina a data a ser exibida
  const displayDate = React.useMemo(() => {
    if (value) return value;
    if (defaultToToday) return new Date();
    return undefined;
  }, [value, defaultToToday]);

  const handleSelect = (date: Date | undefined) => {
    // Se nenhuma data foi selecionada mas defaultToToday está ativo, usa hoje
    const selectedDate = date || (defaultToToday ? new Date() : undefined);
    onChange?.(selectedDate);
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          className={cn(
            'w-full justify-start text-left font-normal',
            !displayDate && 'text-muted-foreground',
            className
          )}
          disabled={disabled}
        >
          <CalendarIcon className="mr-2 h-4 w-4" />
          {displayDate ? (
            // 'P' = data curta do idioma (dd/MM/yyyy em pt/es, MM/dd/yyyy em en)
            format(displayDate, 'P', { locale: dateFnsLocale })
          ) : (
            <span>{placeholder ?? t('common.selectDate')}</span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          selected={displayDate}
          onSelect={handleSelect}
          initialFocus
          locale={dateFnsLocale}
          disabled={fromDate ? (date) => date < fromDate : undefined}
          className="bg-background text-foreground"
        />
      </PopoverContent>
    </Popover>
  );
}
