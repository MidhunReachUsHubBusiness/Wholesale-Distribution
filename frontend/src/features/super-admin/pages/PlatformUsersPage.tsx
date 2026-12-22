import * as React from 'react';
import { Users } from 'lucide-react';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { SearchInput } from '@/components/common/SearchInput';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { fetchPlatformUsers } from '@/features/super-admin/slice/superAdminSlice';
import type { PlatformUserSummary } from '@/types/superAdmin';
import { formatDate } from '@/utils/format';

export const PlatformUsersPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { users, loading } = useAppSelector((s) => s.superAdmin);
  const [search, setSearch] = React.useState('');

  React.useEffect(() => {
    void dispatch(fetchPlatformUsers());
  }, [dispatch]);

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.fullName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.phone.toLowerCase().includes(q),
    );
  }, [users, search]);

  const columns: TableColumn<PlatformUserSummary>[] = [
    {
      key: 'user',
      header: 'Platform User',
      cell: (row) => (
        <div className="flex items-center gap-3">
          <Avatar name={row.fullName} size="sm" />
          <div>
            <div className="flex items-center gap-2">
              <span className="font-medium text-slate-900 dark:text-zinc-100">
                {row.fullName}
              </span>
              {row.isPlatformAdmin && <Badge variant="accent">Platform Admin</Badge>}
            </div>
            <p className="text-xs text-slate-500 dark:text-zinc-400">{row.email}</p>
          </div>
        </div>
      ),
    },
    {
      key: 'phone',
      header: 'Phone',
      cell: (row) => <span className="text-xs text-slate-600 dark:text-zinc-300">{row.phone}</span>,
    },
    {
      key: 'businesses',
      header: 'Businesses',
      cell: (row) => (
        <span className="text-xs font-medium text-slate-800 dark:text-zinc-200">
          {row.businessCount} {row.businessCount === 1 ? 'tenant' : 'tenants'}
        </span>
      ),
    },
    {
      key: 'verified',
      header: 'Email Status',
      cell: (row) => (
        <Badge variant={row.emailVerified ? 'success' : 'warning'} dot>
          {row.emailVerified ? 'Verified' : 'Unverified'}
        </Badge>
      ),
    },
    {
      key: 'joined',
      header: 'Registered',
      cell: (row) => (
        <span className="text-xs text-slate-500 dark:text-zinc-400">
          {formatDate(row.createdAt)}
        </span>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Platform Users"
        description="Global directory of SaaS accounts, platform administrators, and multi-tenant memberships."
      />

      <SearchInput
        value={search}
        onChange={setSearch}
        placeholder="Search platform users by name or email..."
        className="sm:w-80"
      />

      {loading && users.length === 0 ? (
        <TableSkeleton rows={5} cols={5} />
      ) : (
        <DataTable
          data={filtered}
          columns={columns}
          keyExtractor={(u) => u.id}
          emptyState={
            <EmptyState
              icon={<Users className="h-5 w-5" />}
              title="No users found"
              description="No platform user accounts match your search."
            />
          }
          mobileCardRenderer={(row) => (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-slate-900 dark:text-zinc-100">
                  {row.fullName}
                </span>
                <Badge variant={row.emailVerified ? 'success' : 'warning'} dot>
                  {row.emailVerified ? 'Verified' : 'Pending'}
                </Badge>
              </div>
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                {row.email} &middot; {row.businessCount} businesses
              </p>
            </div>
          )}
        />
      )}
    </div>
  );
};
