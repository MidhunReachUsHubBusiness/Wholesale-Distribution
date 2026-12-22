import * as React from 'react';
import { cn } from '@/utils/cn';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  error?: boolean;
  leftAddon?: React.ReactNode;
  rightAddon?: React.ReactNode;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, error, leftAddon, rightAddon, disabled, ...props }, ref) => {
    if (leftAddon || rightAddon) {
      return (
        <div
          className={cn(
            'flex items-center h-9 w-full rounded-lg border bg-white text-sm transition-colors',
            'dark:bg-zinc-900',
            error
              ? 'border-rose-500 focus-within:ring-2 focus-within:ring-rose-500/20 dark:border-rose-500'
              : 'border-slate-300 focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-500/15 dark:border-zinc-700 dark:focus-within:border-indigo-400',
            disabled && 'opacity-60 bg-slate-50 dark:bg-zinc-900/50 cursor-not-allowed',
            className,
          )}
        >
          {leftAddon && (
            <span className="pl-3 pr-2 text-slate-400 dark:text-zinc-500 flex items-center shrink-0">
              {leftAddon}
            </span>
          )}
          <input
            ref={ref}
            disabled={disabled}
            className={cn(
              'w-full h-full bg-transparent px-3 text-slate-900 placeholder:text-slate-400 focus:outline-none',
              'dark:text-zinc-100 dark:placeholder:text-zinc-500',
              Boolean(leftAddon) && 'pl-0',
              Boolean(rightAddon) && 'pr-0',
            )}
            {...props}
          />
          {rightAddon && (
            <span className="pr-3 pl-2 text-slate-400 dark:text-zinc-500 flex items-center shrink-0">
              {rightAddon}
            </span>
          )}
        </div>
      );
    }

    return (
      <input
        ref={ref}
        disabled={disabled}
        className={cn(
          'flex h-9 w-full rounded-lg border bg-white px-3 py-1.5 text-sm text-slate-900 transition-colors',
          'placeholder:text-slate-400 focus:outline-none focus:ring-2',
          'dark:bg-zinc-900 dark:text-zinc-100 dark:placeholder:text-zinc-500',
          error
            ? 'border-rose-500 focus:border-rose-500 focus:ring-rose-500/20 dark:border-rose-500'
            : 'border-slate-300 focus:border-indigo-500 focus:ring-indigo-500/15 dark:border-zinc-700 dark:focus:border-indigo-400',
          'disabled:cursor-not-allowed disabled:opacity-60 disabled:bg-slate-50 dark:disabled:bg-zinc-900/50',
          className,
        )}
        {...props}
      />
    );
  },
);

Input.displayName = 'Input';
