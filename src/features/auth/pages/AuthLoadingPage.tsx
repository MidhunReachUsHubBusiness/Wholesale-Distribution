import * as React from 'react';
import { Loader2 } from 'lucide-react';
import { Logo } from '@/components/common/Logo';

export const AuthLoadingPage: React.FC<{ message?: string }> = ({
  message = 'Verifying your session and tenant permissions...',
}) => {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 p-6 dark:bg-zinc-950">
      <div className="flex flex-col items-center text-center">
        <Logo subtitle="Wholesale Suite" />
        <div className="mt-6 flex items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs font-medium text-slate-600 shadow-2xs dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
          <Loader2 className="h-4 w-4 animate-spin text-indigo-600 dark:text-indigo-400" />
          <span>{message}</span>
        </div>
      </div>
    </div>
  );
};
