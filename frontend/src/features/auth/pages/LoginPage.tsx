import * as React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { useAppDispatch } from '@/app/store/hooks';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Button } from '@/components/ui/Button';
import { Card, CardContent } from '@/components/ui/Card';
import { Checkbox } from '@/components/ui/Checkbox';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { env } from '@/config/env';
import { DemoCredentialsPanel } from '@/features/auth/components/DemoCredentialsPanel';
import { useAuth } from '@/features/auth/hooks/useAuth';
import {
  clearAuthError,
  loginUser,
  setPendingVerificationEmail,
} from '@/features/auth/slice/authSlice';

const REMEMBERED_EMAIL_KEY = 'vantix_remembered_email';

const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid work email address'),
  password: z.string().min(1, 'Password is required'),
  rememberMe: z.boolean(),
});

type LoginFormValues = z.infer<typeof loginSchema>;

export const LoginPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const { submitting, error } = useAuth();
  const [unverifiedEmail, setUnverifiedEmail] = React.useState<string | null>(null);

  const rememberedEmail =
    typeof window !== 'undefined' ? window.localStorage.getItem(REMEMBERED_EMAIL_KEY) ?? '' : '';

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors },
  } = useForm<LoginFormValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: rememberedEmail,
      password: '',
      rememberMe: Boolean(rememberedEmail),
    },
  });

  React.useEffect(() => {
    dispatch(clearAuthError());
  }, [dispatch]);

  const rememberMe = watch('rememberMe');

  const onSubmit = async (values: LoginFormValues) => {
    setUnverifiedEmail(null);
    if (values.rememberMe) {
      window.localStorage.setItem(REMEMBERED_EMAIL_KEY, values.email.trim());
    } else {
      window.localStorage.removeItem(REMEMBERED_EMAIL_KEY);
    }

    const result = await dispatch(loginUser(values));

    if (loginUser.fulfilled.match(result)) {
      const { user, memberships } = result.payload;
      toast.success(`Welcome back, ${user.fullName}`);

      const returnTo = (location.state as { from?: string } | null)?.from;
      if (returnTo && returnTo !== '/login') {
        navigate(returnTo, { replace: true });
        return;
      }

      if (user.isPlatformAdmin && memberships.length === 0) {
        navigate('/platform/dashboard', { replace: true });
      } else if (memberships.length === 1) {
        navigate('/app/dashboard', { replace: true });
      } else {
        navigate('/businesses', { replace: true });
      }
      return;
    }

    if (loginUser.rejected.match(result)) {
      const payload = result.payload;
      if (payload?.code === 'EMAIL_NOT_VERIFIED') {
        setUnverifiedEmail(values.email.trim());
        dispatch(setPendingVerificationEmail(values.email.trim()));
      }
    }
  };

  return (
    <div>
      <Card>
        <CardContent className="p-6">
          <div className="mb-5">
            <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-zinc-100">
              Sign in to Vantix OS
            </h1>
            <p className="mt-1 text-xs text-slate-500 dark:text-zinc-400">
              Access your wholesale distribution workspaces and admin console.
            </p>
          </div>

          {error && (
            <AlertBanner
              variant={unverifiedEmail ? 'warning' : 'danger'}
              message={error}
              className="mb-4"
              action={
                unverifiedEmail ? (
                  <Button
                    size="xs"
                    variant="outline"
                    onClick={() => navigate('/verify-email')}
                  >
                    Verify Email
                  </Button>
                ) : undefined
              }
            />
          )}

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
            <FormField label="Work Email" htmlFor="login-email" error={errors.email?.message} required>
              <Input
                id="login-email"
                type="email"
                autoComplete="email"
                placeholder="name@company.com"
                error={Boolean(errors.email)}
                {...register('email')}
              />
            </FormField>

            <FormField
              label="Password"
              htmlFor="login-password"
              error={errors.password?.message}
              required
            >
              <PasswordInput
                id="login-password"
                autoComplete="current-password"
                placeholder="Enter your password"
                error={Boolean(errors.password)}
                {...register('password')}
              />
            </FormField>

            <div className="flex items-center justify-between pt-0.5">
              <Checkbox
                label="Remember email"
                checked={rememberMe}
                onChange={(e) => setValue('rememberMe', e.target.checked)}
              />
              <Link
                to="/forgot-password"
                className="text-xs font-medium text-indigo-600 hover:text-indigo-700 dark:text-indigo-400 dark:hover:text-indigo-300"
              >
                Forgot password?
              </Link>
            </div>

            <Button type="submit" loading={submitting} className="w-full">
              Sign In
            </Button>
          </form>

          <p className="mt-5 text-center text-xs text-slate-500 dark:text-zinc-400">
            New to Vantix?{' '}
            <Link
              to="/register"
              className="font-medium text-indigo-600 hover:text-indigo-700 dark:text-indigo-400"
            >
              Create an account
            </Link>
          </p>
        </CardContent>
      </Card>

      {env.apiMode === 'mock' && (
        <DemoCredentialsPanel
          onSelect={(email, password) => {
            setValue('email', email, { shouldValidate: true });
            setValue('password', password, { shouldValidate: true });
            dispatch(clearAuthError());
            setUnverifiedEmail(null);
          }}
        />
      )}
    </div>
  );
};
