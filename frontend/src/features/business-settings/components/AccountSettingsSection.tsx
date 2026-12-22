import * as React from 'react';
import { useNavigate } from 'react-router-dom';
import { zodResolver } from '@hookform/resolvers/zod';
import { LogOut, Upload } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { useAppDispatch } from '@/app/store/hooks';
import { env } from '@/config/env';
import { fileService } from '@/services/api/fileService';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/Card';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { authService } from '@/features/auth/services/authService';
import { logoutUser, updateUserProfile } from '@/features/auth/slice/authSlice';
import type { ApiError } from '@/types/api';
import { passwordStrengthSchema, phoneSchema } from '@/utils/validators';

const profileSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name is required'),
  phone: phoneSchema,
  avatarUrl: z.string().optional(),
});

const passwordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required'),
    newPassword: passwordStrengthSchema,
    confirmPassword: z.string().min(1, 'Confirm your new password'),
  })
  .refine((d) => d.newPassword === d.confirmPassword, {
    path: ['confirmPassword'],
    message: 'New passwords do not match',
  });

type ProfileFormValues = z.infer<typeof profileSchema>;
type PasswordFormValues = z.infer<typeof passwordSchema>;

export const AccountSettingsSection: React.FC = () => {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [savingProfile, setSavingProfile] = React.useState(false);
  const [savingPassword, setSavingPassword] = React.useState(false);

  const profileForm = useForm<ProfileFormValues>({
    resolver: zodResolver(profileSchema),
    defaultValues: {
      fullName: user?.fullName ?? '',
      phone: user?.phone ?? '',
      avatarUrl: user?.avatarUrl ?? '',
    },
  });

  const passwordForm = useForm<PasswordFormValues>({
    resolver: zodResolver(passwordSchema),
    defaultValues: {
      currentPassword: '',
      newPassword: '',
      confirmPassword: '',
    },
  });

  React.useEffect(() => {
    if (user) {
      profileForm.reset({
        fullName: user.fullName,
        phone: user.phone,
        avatarUrl: user.avatarUrl ?? '',
      });
    }
  }, [user, profileForm]);

  const avatarUrl = profileForm.watch('avatarUrl');
  const fullName = profileForm.watch('fullName');

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1024 * 1024) {
      toast.error('Profile image must be under 1 MB');
      return;
    }
    if (env.apiMode === 'api') {
      try {
        const updatedUser = await fileService.uploadAvatar(file);
        profileForm.setValue('avatarUrl', updatedUser.avatarUrl ?? '', { shouldDirty: false });
        await dispatch(
          updateUserProfile({
            fullName: profileForm.getValues('fullName'),
            phone: profileForm.getValues('phone'),
            avatarUrl: updatedUser.avatarUrl ?? '',
          }),
        );
        toast.success('Profile photo uploaded to cloud storage');
      } catch (err) {
        toast.error((err as ApiError).message || 'Failed to upload profile photo');
      }
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        profileForm.setValue('avatarUrl', reader.result, { shouldDirty: true });
      }
    };
    reader.readAsDataURL(file);
  };

  const submitProfile = async (values: ProfileFormValues) => {
    setSavingProfile(true);
    const res = await dispatch(updateUserProfile(values));
    setSavingProfile(false);
    if (updateUserProfile.fulfilled.match(res)) {
      toast.success('Profile updated');
    } else {
      toast.error(res.payload?.message ?? 'Unable to update profile');
    }
  };

  const submitPassword = async (values: PasswordFormValues) => {
    setSavingPassword(true);
    try {
      const res = await authService.changePassword(values);
      toast.success(res.message);
      passwordForm.reset();
    } catch (err) {
      const apiErr = err as ApiError;
      if (apiErr.fieldErrors?.currentPassword) {
        passwordForm.setError('currentPassword', { message: apiErr.fieldErrors.currentPassword });
      }
      toast.error(apiErr.message || 'Could not change password');
    } finally {
      setSavingPassword(false);
    }
  };

  const handleLogout = async () => {
    await dispatch(logoutUser());
    toast.success('Signed out safely');
    navigate('/login');
  };

  if (!user) return null;

  return (
    <div className="space-y-6">
      <form onSubmit={profileForm.handleSubmit(submitProfile)} noValidate>
        <Card>
          <CardHeader>
            <CardTitle>User Profile &amp; Contact Information</CardTitle>
            <CardDescription>
              Personal identity shared across all wholesale businesses you belong to.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
              <Avatar src={avatarUrl} name={fullName || user.fullName} size="xl" />
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-slate-700 dark:text-zinc-300">
                  Profile Image
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800">
                    <Upload className="h-3.5 w-3.5" />
                    <span>Upload Photo</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleAvatarUpload}
                      className="sr-only"
                    />
                  </label>
                  {avatarUrl && (
                    <Button
                      variant="ghost"
                      size="xs"
                      onClick={() =>
                        profileForm.setValue('avatarUrl', '', { shouldDirty: true })
                      }
                    >
                      Remove
                    </Button>
                  )}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <FormField
                label="Full Name"
                error={profileForm.formState.errors.fullName?.message}
                required
              >
                <Input
                  error={Boolean(profileForm.formState.errors.fullName)}
                  {...profileForm.register('fullName')}
                />
              </FormField>

              <FormField label="Work Email" hint="Primary login identifier">
                <Input value={user.email} disabled />
              </FormField>

              <FormField
                label="Phone Number"
                error={profileForm.formState.errors.phone?.message}
                required
              >
                <Input
                  error={Boolean(profileForm.formState.errors.phone)}
                  {...profileForm.register('phone')}
                />
              </FormField>
            </div>
          </CardContent>
          <CardFooter>
            <Button
              type="submit"
              loading={savingProfile}
              disabled={!profileForm.formState.isDirty}
            >
              Save Profile
            </Button>
          </CardFooter>
        </Card>
      </form>

      <form onSubmit={passwordForm.handleSubmit(submitPassword)} noValidate>
        <Card>
          <CardHeader>
            <CardTitle>Change Password</CardTitle>
            <CardDescription>
              Use a strong password containing uppercase, lowercase, digits, and symbols.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <FormField
              label="Current Password"
              error={passwordForm.formState.errors.currentPassword?.message}
              required
            >
              <PasswordInput
                error={Boolean(passwordForm.formState.errors.currentPassword)}
                {...passwordForm.register('currentPassword')}
              />
            </FormField>

            <FormField
              label="New Password"
              error={passwordForm.formState.errors.newPassword?.message}
              required
            >
              <PasswordInput
                error={Boolean(passwordForm.formState.errors.newPassword)}
                {...passwordForm.register('newPassword')}
              />
            </FormField>

            <FormField
              label="Confirm New Password"
              error={passwordForm.formState.errors.confirmPassword?.message}
              required
            >
              <PasswordInput
                error={Boolean(passwordForm.formState.errors.confirmPassword)}
                {...passwordForm.register('confirmPassword')}
              />
            </FormField>
          </CardContent>
          <CardFooter>
            <Button type="submit" loading={savingPassword}>
              Update Password
            </Button>
          </CardFooter>
        </Card>
      </form>

      <Card>
        <CardHeader>
          <CardTitle>Session Management</CardTitle>
          <CardDescription>
            Sign out of your active session on this browser.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex items-center justify-between gap-4">
          <p className="text-xs text-slate-500 dark:text-zinc-400">
            Signed in as <span className="font-medium text-slate-800 dark:text-zinc-200">{user.email}</span>
          </p>
          <Button
            variant="danger"
            size="sm"
            onClick={() => void handleLogout()}
            leftIcon={<LogOut className="h-3.5 w-3.5" />}
          >
            Sign Out
          </Button>
        </CardContent>
      </Card>
    </div>
  );
};
