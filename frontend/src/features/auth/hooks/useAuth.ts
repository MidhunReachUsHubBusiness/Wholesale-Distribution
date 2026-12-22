import { useAppSelector } from '@/app/store/hooks';

export function useAuth() {
  return useAppSelector((state) => state.auth);
}
