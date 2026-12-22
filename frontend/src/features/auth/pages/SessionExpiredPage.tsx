import * as React from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ClockAlert, LogIn } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Card, CardContent } from '@/components/ui/Card';

export const SessionExpiredPage: React.FC = () => {
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from;

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6 dark:bg-zinc-950">
      <Card className="w-full max-w-md">
        <CardContent className="p-6 text-center">
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-amber-50 text-amber-600 dark:bg-amber-950/50 dark:text-amber-400">
            <ClockAlert className="h-5 w-5" />
          </div>
          <h1 className="text-lg font-semibold text-slate-900 dark:text-zinc-100">
            Session expired
          </h1>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-zinc-400">
            Your authentication session timed out or could not be refreshed. Sign in again to
            continue working securely.
          </p>
          <div className="mt-6">
            <Link to="/login" state={{ from }}>
              <Button className="w-full" leftIcon={<LogIn className="h-4 w-4" />}>
                Sign In Again
              </Button>
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
};
