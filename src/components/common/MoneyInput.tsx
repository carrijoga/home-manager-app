import { ChangeEvent,useEffect, useState } from 'react';

import { Input } from '@/components/ui/input';
import { formatCurrency } from '@/utils/formatters';

interface MoneyInputProps {
  value: number | null;
  onChange: (value: number | null) => void;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  id?: string;
  allowNegative?: boolean;
}

export default function MoneyInput({
  value,
  onChange,
  placeholder = formatCurrency(0),
  className,
  disabled,
  id,
  allowNegative = false,
}: MoneyInputProps) {
  // A leitura (handleChange) usa só os dígitos e o "-", então a pontuação do idioma
  // pode variar sem afetar o valor digitado.
  const formatToBRL = (val: number | null) => (val === null ? '' : formatCurrency(val));

  const [displayValue, setDisplayValue] = useState(() => formatToBRL(value));

  useEffect(() => {
    setDisplayValue(formatToBRL(value));
  }, [value]);

  const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
    const inputValue = e.target.value;

    if (!inputValue) {
      onChange(null);
      return;
    }

    const isNegative = allowNegative && inputValue.includes('-');
    const numericString = inputValue.replace(/\D/g, '');

    if (!numericString) {
      onChange(null);
      return;
    }

    let num = parseInt(numericString, 10) / 100;

    if (isNegative) {
      num = -num;
    }

    onChange(num);
  };

  return (
    <Input
      id={id}
      value={displayValue}
      onChange={handleChange}
      placeholder={placeholder}
      className={className}
      disabled={disabled}
      inputMode="numeric"
    />
  );
}
