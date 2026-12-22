import * as React from 'react';
import { cn } from '@/utils/cn';

export interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
  description?: string;
  disabled?: boolean;
  id?: string;
  className?: string;
}

export const Switch: React.FC<SwitchProps> = ({
  checked,
  onChange,
  label,
  description,
  disabled = false,
  id,
  className,
}) => {
  const generatedId = React.useId();
  const switchId = id ?? generatedId;

  return (
    <div className={cn('flex items-start justify-between gap-4', className)}>
      {(label || description) && (
        <label
          htmlFor={switchId}
          className={cn('flex flex-col', disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer')}
        >
          {label && (
            <span className="text-sm font-medium text-slate-800 dark:text-zinc-200">{label}</span>
          )}
          {description && (
            <span className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">{description}</span>
          )}
        </label>
      )}
      <button
        id={switchId}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(
          'relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-150',
          checked ? 'bg-indigo-600 dark:bg-indigo-500' : 'bg-slate-200 dark:bg-zinc-700',
          disabled && 'opacity-50 cursor-not-allowed',
        )}
      >
        <span
          className={cn(
            'pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition duration-150',
            checked ? 'translate-x-4' : 'translate-x-0',
          )}
        />
      </button>
    </div>
  );
};
