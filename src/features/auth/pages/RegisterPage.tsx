import * as React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { Check, Circle } from 'lucide-react';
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
import { useAuth } from '@/features/auth/hooks/useAuth';
import { clearAuthError, registerUser } from '@/features/auth/slice/authSlice';
import { cn } from '@/utils/cn';
import { evaluatePasswordStrength, passwordStrengthSchema, phoneSchema } from '@/utils/validators';

const registerSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Full name must be at least 2 characters'),
    email: z.string().trim().email('Enter a valid work email address'),
    phone: phoneSchema,
    password: passwordStrengthSchema,
    confirmPassword: z.string().min(1, 'Confirm your password'),
    acceptTerms: z.literal(true, {
      errorMap: () => ({ message: 'You must accept the terms and conditions' }),
    }),
  })
  .refine((data) => data.password === data.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Passwords do not match',
  });

type RegisterFormValues = z.infer<typeof registerSchema>;

export const RegisterPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { submitting, error } = useAuth();

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      fullName: '',
      email: '',
      phone: '',
      password: '',
      confirmPassword: '',
      acceptTerms: undefined as unknown as true,
    },
  });

  React.useEffect(() => {
    dispatch(clearAuthError());
  }, [dispatch]);

  const passwordVal = watch('password') ?? '';
  const acceptTermsVal = Boolean(watch('acceptTerms'));
  const strength = React.useMemo(() => evaluatePasswordStrength(passwordVal), [passwordVal]);

  const onSubmit = async (values: RegisterFormValues) => {
    const result = await dispatch(registerUser(values));
    if (registerUser.fulfilled.match(result)) {
      toast.success('Registration successful. Please verify your email.');
      navigate('/verify-email', { replace: true });
    }
  };

  return (
    <Card>
      <CardContent className="p-6">
        <div className="mb-5">
          <h1 className="text-lg font-semibold tracking-tight text-slate-900 dark:text-zinc-100">
            Create your Vantix account
          </h1>
          <p className="mt-1 text-xs text-slate-500 dark:text-zinc-400">
            Register once to launch your wholesale business or accept team invitations.
          </p>
        </div>

        {error && <AlertBanner variant="danger" message={error} className="mb-4" />}

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
          <FormField
            label="Full Name"
            htmlFor="reg-name"
            error={errors.fullName?.message}
            required
          >
            <Input
              id="reg-name"
              placeholder="e.g. Aarav Mehta"
              error={Boolean(errors.fullName)}
              {...register('fullName')}
            />
          </FormField>

          <FormField label="Work Email" htmlFor="reg-email" error={errors.email?.message} required>
            <Input
              id="reg-email"
              type="email"
              placeholder="name@company.com"
              error={Boolean(errors.email)}
              {...register('email')}
            />
          </FormField>

          <FormField label="Phone Number" htmlFor="reg-phone" error={errors.phone?.message} required>
            <Input
              id="reg-phone"
              type="tel"
              placeholder="+91 98201 44510"
              error={Boolean(errors.phone)}
              {...register('phone')}
            />
          </FormField>

          <FormField
            label="Password"
            htmlFor="reg-password"
            error={errors.password?.message}
            required
          >
            <PasswordInput
              id="reg-password"
              placeholder="Create a strong password"
              error={Boolean(errors.password)}
              {...register('password')}
            />
          </FormField>

          {passwordVal.length > 0 && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-zinc-800 dark:bg-zinc-950/50">
              <div className="flex items-center justify-between text-[11px]">
                <span className="font-medium text-slate-600 dark:text-zinc-300">
                  Password strength
                </span>
                <span
                  className={cn(
                    'font-semibold',
                    strength.score <= 2
                      ? 'text-rose-600 dark:text-rose-400'
                      : strength.score <= 4
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-emerald-600 dark:text-emerald-400',
                  )}
                >
                  {strength.label}
                </span>
              </div>
              <div className="mt-1.5 grid grid-cols-5 gap-1">
                {Array.from({ length: 5 }).map((_, idx) => (
                  <div
                    key={idx}
                    className={cn(
                      'h-1 rounded-full transition-colors',
                      idx < strength.score
                        ? strength.score <= 2
                          ? 'bg-rose-500'
                          : strength.score <= 4
                            ? 'bg-amber-500'
                            : 'bg-emerald-500'
                        : 'bg-slate-200 dark:bg-zinc-800',
                    )}
                  />
                ))}
              </div>
              <ul className="mt-2 grid grid-cols-2 gap-1">
                {strength.checks.map((c) => (
                  <li
                    key={c.label}
                    className={cn(
                      'flex items-center gap-1.5 text-[10px]',
                      c.passed
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-slate-400 dark:text-zinc-500',
                    )}
                  >
                    {c.passed ? (
                      <Check className="h-3 w-3 shrink-0" />
                    ) : (
                      <Circle className="h-2.5 w-2.5 shrink-0" />
                    )}
                    <span>{c.label}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <FormField
            label="Confirm Password"
            htmlFor="reg-confirm"
            error={errors.confirmPassword?.message}
            required
          >
            <PasswordInput
              id="reg-confirm"
              placeholder="Re-enter password"
              error={Boolean(errors.confirmPassword)}
              {...register('confirmPassword')}
            />
          </FormField>

          <FormField error={errors.acceptTerms?.message}>
            <Checkbox
              label="I accept the Terms of Service and Privacy Policy"
              checked={acceptTermsVal}
              onChange={(e) =>
                setValue('acceptTerms', e.target.checked as unknown as true, {
                  shouldValidate: true,
                })
              }
            />
          </FormField>

          <Button type="submit" loading={submitting} className="w-full">
            Create Account
          </Button>
        </form>

        <p className="mt-5 text-center text-xs text-slate-500 dark:text-zinc-400">
          Already have an account?{' '}
          <Link
            to="/login"
            className="font-medium text-indigo-600 hover:text-indigo-700 dark:text-indigo-400"
          >
            Sign in
          </Link>
        </p>
      </CardContent>
    </Card>
  );
};
