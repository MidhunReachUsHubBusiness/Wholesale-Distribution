import * as React from 'react';
import { cn } from '@/utils/cn';

export interface RadioOption {
  value: string;
  label: string;
  description?: string;
  disabled?: boolean;
}

export interface RadioGroupProps {
  name: string;
  value: string;
  onChange: (value: string) => void;
  options: RadioOption[];
  orientation?: 'vertical' | 'horizontal';
  className?: string;
}

export const RadioGroup: React.FC<RadioGroupProps> = ({
  name,
  value,
  onChange,
  options,
  orientation = 'vertical',
  className,
}) => {
  return (
    <div
      role="radiogroup"
      className={cn(
        'flex gap-3',
        orientation === 'vertical' ? 'flex-col' : 'flex-row flex-wrap',
        className,
      )}
    >
      {options.map((option) => {
        const selected = value === option.value;
        return (
          <label
            key={option.value}
            className={cn(
              'flex items-start gap-2.5 rounded-lg border p-3 transition-colors cursor-pointer select-none',
              selected
                ? 'border-indigo-500 bg-indigo-50/40 dark:border-indigo-500/70 dark:bg-indigo-950/20'
                : 'border-slate-200 bg-white hover:border-slate-300 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-zinc-700',
              option.disabled && 'opacity-50 cursor-not-allowed',
            )}
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={selected}
              disabled={option.disabled}
              onChange={() => onChange(option.value)}
              className="sr-only"
            />
            <span
              className={cn(
                'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border transition-colors',
                selected
                  ? 'border-indigo-600 dark:border-indigo-400'
                  : 'border-slate-300 dark:border-zinc-600',
              )}
            >
              {selected && (
                <span className="h-2 w-2 rounded-full bg-indigo-600 dark:bg-indigo-400" />
              )}
            </span>
            <span className="flex flex-col">
              <span className="text-sm font-medium text-slate-900 dark:text-zinc-100 leading-tight">
                {option.label}
              </span>
              {option.description && (
                <span className="text-xs text-slate-500 dark:text-zinc-400 mt-1">
                  {option.description}
                </span>
              )}
            </span>
          </label>
        );
      })}
    </div>
  );
};
