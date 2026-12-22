import * as React from 'react';
import { Link } from 'react-router-dom';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { fetchReplacements } from '@/features/returns/slice/returnsSlice';
import type { ReplacementOrder } from '@/features/returns/types/returns';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import { formatDate } from '@/utils/format';

export const ReplacementsPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId } = useTenant();

  const { replacements, loading, error } = useAppSelector((s) => s.returns);

  React.useEffect(() => {
    if (!activeTenantId) return;
    void dispatch(fetchReplacements(activeTenantId));
  }, [activeTenantId, dispatch]);

  const columns: TableColumn<ReplacementOrder>[] = [
    {
      key: 'rep',
      header: 'Replacement #',
      cell: (r) => (
        <div>
          <p className="font-mono font-semibold text-slate-900 dark:text-zinc-100">
            {r.replacementNumber}
          </p>
          <p className="text-[11px] text-slate-500">Created {formatDate(r.createdAt)}</p>
        </div>
      ),
    },
    { key: 'return', header: 'Source Return', cell: (r) => <span className="font-mono">{r.returnNumber}</span> },
    { key: 'customer', header: 'Customer', cell: (r) => r.customerName },
    { key: 'warehouse', header: 'Dispatch Warehouse', cell: (r) => r.warehouseName },
    {
      key: 'items',
      header: 'Replacement Items',
      cell: (r) => (
        <span className="text-xs">
          {r.items.map((i) => `${i.sku} (${i.quantity})`).join(', ')}
        </span>
      ),
    },
    {
      key: 'so',
      header: 'Linked Sales Order',
      cell: (r) => (
        <Link
          to={`/app/sales/orders/${r.linkedSalesOrderId}`}
          className="font-mono font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
        >
          {r.linkedSalesOrderNumber}
        </Link>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (r) => (
        <Badge variant={r.status === 'completed' ? 'success' : 'info'}>
          <span className="capitalize">{r.status.replace(/_/g, ' ')}</span>
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      cell: (r) => (
        <Link to={`/app/sales/orders/${r.linkedSalesOrderId}`}>
          <Button size="xs" variant="outline">
            Track Fulfilment
          </Button>
        </Link>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Replacement Orders"
        description="Track replacement orders spawned from approved sales returns. Stock reservation and warehouse dispatch use the central sales pipeline."
      />

      {error && <AlertBanner variant="danger" title="Error loading replacements" message={error} />}

      {loading ? (
        <TableSkeleton />
      ) : (
        <Card>
          <CardContent className="p-0">
            <DataTable<ReplacementOrder>
              columns={columns}
              data={replacements}
              keyExtractor={(r) => r.id}
              emptyState={
                <EmptyState
                  title="No replacement orders yet"
                  description="Approve a sales return and choose Replace to reserve replacement stock and schedule dispatch."
                />
              }
            />
          </CardContent>
        </Card>
      )}
    </div>
  );
};
