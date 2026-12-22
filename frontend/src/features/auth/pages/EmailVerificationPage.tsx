import * as React from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { MailCheck } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { useAppDispatch } from '@/app/store/hooks';
import { env } from '@/config/env';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Button } from '@/components/ui/Button';
import { Card, CardContent } from '@/components/ui/Card';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { authService } from '@/features/auth/services/authService';
import { clearAuthError, verifyUserEmail } from '@/features/auth/slice/authSlice';
import type { ApiError } from '@/types/api';

const verifySchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
  code: z.string().trim().length(6, 'Enter the 6-digit verification code'),
});

type VerifyFormValues = z.infer<typeof verifySchema>;

export const EmailVerificationPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { pendingVerificationEmail, submitting, error } = useAuth();
  const [resending, setResending] = React.useState(false);
  const [cooldown, setCooldown] = React.useState(0);

  const defaultEmail = searchParams.get('email') ?? pendingVerificationEmail ?? '';

  const {
    register,
    handleSubmit,
    getValues,
    formState: { errors },
  } = useForm<VerifyFormValues>({
    resolver: zodResolver(verifySchema),
    defaultValues: {
      email: defaultEmail,
      code: '',
    },
  });

  React.useEffect(() => {
    dispatch(clearAuthError());
  }, [dispatch]);

  React.useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  const onSubmit = async (values: VerifyFormValues) => {
    const result = await dispatch(verifyUserEmail(values));
    if (verifyUserEmail.fulfilled.match(result)) {
      toast.success('Email verified successfully');
      const { memberships } = result.payload;
      navigate(memberships.length === 1 ? '/app/dashboard' : '/businesses', { replace: true });
    }
  };

  const handleResend = async () => {
    const email = getValues('email');
    if (!email) {
      toast.error('Enter your email address first');
      return;
    }
    setResending(true);
    try {
      const res = await authService.resendVerification(email);
      toast.success(res.message);
      setCooldown(30);
    } catch (err) {
      toast.error((err as ApiError).message || 'Unable to resend verification code.');
    } finally {
      setResending(false);
    }
  };

  return (
    <Card>
      <CardContent className="p-6">
        <div className="mb-5 text-center">
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 dark:bg-indigo-950/50 dark:text-indigo-400">
            <MailCheck className="h-5 w-5" />
          </div>
          <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-zinc-100">
            Verify your email address
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-zinc-400">
            Enter the 6-digit verification code sent to your email.
            {env.apiMode === 'mock' && (
              <>
                {' '}Mock code:{' '}
                <span className="font-mono font-semibold text-slate-800 dark:text-zinc-200">123456</span>
              </>
            )}
          </p>
        </div>

        {error && <AlertBanner variant="danger" message={error} className="mb-4" />}

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
          <FormField label="Email Address" htmlFor="ver-email" error={errors.email?.message} required>
            <Input
              id="ver-email"
              type="email"
              placeholder="name@company.com"
              error={Boolean(errors.email)}
              {...register('email')}
            />
          </FormField>

          <FormField
            label="Verification Code"
            htmlFor="ver-code"
            error={errors.code?.message}
            required
          >
            <Input
              id="ver-code"
              inputMode="numeric"
              maxLength={6}
              placeholder="123456"
              className="font-mono tracking-widest"
              error={Boolean(errors.code)}
              {...register('code')}
            />
          </FormField>

          <Button type="submit" loading={submitting} className="w-full">
            Verify &amp; Continue
          </Button>
        </form>

        <div className="mt-4 flex items-center justify-between text-xs">
          <button
            type="button"
            disabled={resending || cooldown > 0}
            onClick={() => void handleResend()}
            className="font-medium text-indigo-600 hover:text-indigo-700 disabled:opacity-50 dark:text-indigo-400 cursor-pointer"
          >
            {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend verification code'}
          </button>
          <Link
            to="/login"
            className="text-slate-500 hover:text-slate-800 dark:text-zinc-400 dark:hover:text-zinc-200"
          >
            Back to Sign In
          </Link>
        </div>
      </CardContent>
    </Card>
  );
};
