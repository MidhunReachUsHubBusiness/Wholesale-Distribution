import * as React from 'react';
import { Link } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeft, MailCheck } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Button } from '@/components/ui/Button';
import { Card, CardContent } from '@/components/ui/Card';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { authService } from '@/features/auth/services/authService';
import type { ApiError } from '@/types/api';

const forgotSchema = z.object({
  email: z.string().trim().email('Enter a valid email address'),
});

type ForgotFormValues = z.infer<typeof forgotSchema>;

export const ForgotPasswordPage: React.FC = () => {
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [submittedEmail, setSubmittedEmail] = React.useState<string | null>(null);
  const [demoToken, setDemoToken] = React.useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ForgotFormValues>({
    resolver: zodResolver(forgotSchema),
  });

  const onSubmit = async (values: ForgotFormValues) => {
    setSubmitting(true);
    setError(null);
    try {
      const res = await authService.forgotPassword(values);
      setSubmittedEmail(values.email);
      setDemoToken(res.demoResetToken ?? null);
      toast.success('Reset instructions sent');
    } catch (err) {
      setError((err as ApiError).message || 'Unable to process reset request.');
    } finally {
      setSubmitting(false);
    }
  };

  if (submittedEmail) {
    return (
      <Card>
        <CardContent className="p-6 text-center">
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-400">
            <MailCheck className="h-5 w-5" />
          </div>
          <h1 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
            Check your inbox
          </h1>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-500 dark:text-zinc-400">
            If an account exists for <span className="font-medium text-slate-800 dark:text-zinc-200">{submittedEmail}</span>, we have sent password reset instructions.
          </p>

          {demoToken && (
            <div className="mt-4 rounded-lg border border-indigo-200 bg-indigo-50/70 p-3 text-left dark:border-indigo-800/60 dark:bg-indigo-950/30">
              <p className="text-[11px] font-medium text-indigo-800 dark:text-indigo-300">
                Mock Mode Reset Shortcut
              </p>
              <Link
                to={`/reset-password?token=${encodeURIComponent(demoToken)}`}
                className="mt-1 inline-block text-xs font-semibold text-indigo-600 underline dark:text-indigo-400"
              >
                Open Reset Password Screen &rarr;
              </Link>
            </div>
          )}

          <div className="mt-5 flex flex-col gap-2">
            <Link to="/login">
              <Button variant="outline" className="w-full" leftIcon={<ArrowLeft className="h-4 w-4" />}>
                Back to Sign In
              </Button>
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
            Reset your password
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-zinc-400">
            Enter your account email and we will send a secure password reset link.
          </p>
        </div>

        {error && <AlertBanner variant="danger" message={error} className="mb-4" />}

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
          <FormField label="Work Email" htmlFor="fp-email" error={errors.email?.message} required>
            <Input
              id="fp-email"
              type="email"
              placeholder="name@company.com"
              error={Boolean(errors.email)}
              {...register('email')}
            />
          </FormField>

          <Button type="submit" loading={submitting} className="w-full">
            Send Reset Link
          </Button>
        </form>

        <div className="mt-5 text-center">
          <Link
            to="/login"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-200"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Sign In
          </Link>
        </div>
      </CardContent>
    </Card>
  );
};
