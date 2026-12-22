import * as React from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { CheckCircle2 } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { env } from '@/config/env';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Button } from '@/components/ui/Button';
import { Card, CardContent } from '@/components/ui/Card';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { authService } from '@/features/auth/services/authService';
import type { ApiError } from '@/types/api';
import { passwordStrengthSchema } from '@/utils/validators';

const resetSchema = z
  .object({
    token: z.string().trim().min(1, 'Reset token is required'),
    password: passwordStrengthSchema,
    confirmPassword: z.string().min(1, 'Please confirm your password'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match',
  });

type ResetFormValues = z.infer<typeof resetSchema>;

export const ResetPasswordPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const initialToken = searchParams.get('token') ?? (env.apiMode === 'mock' ? 'demo-reset-token' : '');

  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [success, setSuccess] = React.useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ResetFormValues>({
    resolver: zodResolver(resetSchema),
    defaultValues: {
      token: initialToken,
      password: '',
      confirmPassword: '',
    },
  });

  const onSubmit = async (values: ResetFormValues) => {
    setSubmitting(true);
    setError(null);
    try {
      await authService.resetPassword(values);
      setSuccess(true);
      toast.success('Password reset successfully');
    } catch (err) {
      setError((err as ApiError).message || 'Could not reset password.');
    } finally {
      setSubmitting(false);
    }
  };

  if (success) {
    return (
      <Card>
        <CardContent className="p-6 text-center">
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-400">
            <CheckCircle2 className="h-5 w-5" />
          </div>
          <h1 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
            Password updated
          </h1>
          <p className="mt-1.5 text-xs text-slate-500 dark:text-zinc-400">
            Your password has been reset. You can now sign in with your new credentials.
          </p>
          <div className="mt-5">
            <Link to="/login">
              <Button className="w-full">Continue to Sign In</Button>
            </Link>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardContent className="p-6">
        <div className="mb-5">
          <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-zinc-100">
            Set a new password
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-zinc-400">
            Choose a strong password for your Vantix account.
          </p>
        </div>

        {error && <AlertBanner variant="danger" message={error} className="mb-4" />}

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
          <FormField
            label="Reset Token"
            htmlFor="rp-token"
            error={errors.token?.message}
            hint={env.apiMode === 'mock' ? "Use 'demo-reset-token' in Phase 1 mock mode." : undefined}
            required
          >
            <Input
              id="rp-token"
              error={Boolean(errors.token)}
              {...register('token')}
            />
          </FormField>

          <FormField
            label="New Password"
            htmlFor="rp-password"
            error={errors.password?.message}
            required
          >
            <PasswordInput
              id="rp-password"
              placeholder="Minimum 8 characters with symbols"
              error={Boolean(errors.password)}
              {...register('password')}
            />
          </FormField>

          <FormField
            label="Confirm Password"
            htmlFor="rp-confirm"
            error={errors.confirmPassword?.message}
            required
          >
            <PasswordInput
              id="rp-confirm"
              placeholder="Confirm new password"
              error={Boolean(errors.confirmPassword)}
              {...register('confirmPassword')}
            />
          </FormField>

          <Button type="submit" loading={submitting} className="w-full">
            Update Password
          </Button>
        </form>
      </CardContent>
    </Card>
  );
};
