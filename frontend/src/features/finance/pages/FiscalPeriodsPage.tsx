import * as React from 'react';
import { Lock, LockOpen, ShieldAlert } from 'lucide-react';
import { toast } from 'sonner';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { financeService } from '@/features/finance/services/financeService';
import { fetchFiscalPeriods } from '@/features/finance/slice/financeSlice';
import type { FiscalPeriod, FiscalPeriodStatus } from '@/features/finance/types/accounting';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import type { ApiError } from '@/types/api';
import { formatDate, formatDateTime } from '@/utils/format';

const PERIOD_BADGE: Record<FiscalPeriodStatus, 'success' | 'warning' | 'danger'> = {
  open: 'success',
  soft_closed: 'warning',
  closed: 'danger',
};

export const FiscalPeriodsPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId, activeTenant } = useTenant();
  const { can } = usePermission();
  const canManage = can('finance.manage_periods');

  const { periods, loading, error } = useAppSelector((s) => s.finance);
  const [confirmAction, setConfirmAction] = React.useState<{
    period: FiscalPeriod;
    action: 'soft-close' | 'close' | 'reopen';
  } | null>(null);
  const [acting, setActing] = React.useState(false);

  const loadPeriods = React.useCallback(() => {
    if (!activeTenantId) return;
    void dispatch(fetchFiscalPeriods(activeTenantId));
  }, [activeTenantId, dispatch]);

  React.useEffect(() => {
    loadPeriods();
  }, [loadPeriods]);

  const handleConfirm = async () => {
    if (!activeTenantId || !confirmAction) return;
    setActing(true);
    try {
      const updated = await financeService.periodAction(
        activeTenantId,
        confirmAction.period.id,
        confirmAction.action,
      );
      toast.success(`Period ${updated.name} is now ${updated.status.replace(/_/g, ' ')}.`);
      setConfirmAction(null);
      loadPeriods();
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not update period status');
    } finally {
      setActing(false);
    }
  };

  const columns: TableColumn<FiscalPeriod>[] = [
    {
      key: 'period',
      header: 'Fiscal Period',
      cell: (p) => (
        <div>
          <p className="font-semibold text-slate-900 dark:text-zinc-100">{p.name}</p>
          <p className="font-mono text-[11px] text-slate-500">
            {p.fiscalYearLabel} • {p.code}
          </p>
        </div>
      ),
    },
    {
      key: 'dates',
      header: 'Date Range',
      cell: (p) => (
        <span className="font-mono text-xs">
          {formatDate(p.startDate)} – {formatDate(p.endDate)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (p) => (
        <Badge variant={PERIOD_BADGE[p.status]} dot>
          <span className="capitalize">{p.status.replace(/_/g, ' ')}</span>
        </Badge>
      ),
    },
    {
      key: 'audit',
      header: 'Last Lock / Reopen Audit',
      cell: (p) =>
        p.closedByName ? (
          <div className="text-xs text-slate-500">
            <p>{p.status === 'open' ? `Reopened by ${p.reopenedByName}` : `Locked by ${p.closedByName}`}</p>
            <p className="text-[11px]">
              {formatDateTime(p.status === 'open' ? p.reopenedAt : p.closedAt)}
            </p>
          </div>
        ) : (
          <span className="text-xs text-slate-400">Active open period</span>
        ),
    },
    {
      key: 'actions',
      header: 'Period Controls',
      className: 'text-right',
      cell: (p) =>
        canManage ? (
          <div className="flex items-center justify-end gap-1.5">
            {p.status === 'open' && (
              <>
                <Button
                  size="xs"
                  variant="outline"
                  leftIcon={<ShieldAlert className="h-3.5 w-3.5" />}
                  onClick={() => setConfirmAction({ period: p, action: 'soft-close' })}
                >
                  Soft-Close
                </Button>
                <Button
                  size="xs"
                  variant="danger"
                  leftIcon={<Lock className="h-3.5 w-3.5" />}
                  onClick={() => setConfirmAction({ period: p, action: 'close' })}
                >
                  Close
                </Button>
              </>
            )}
            {p.status === 'soft_closed' && (
              <>
                <Button
                  size="xs"
                  variant="outline"
                  leftIcon={<LockOpen className="h-3.5 w-3.5" />}
                  onClick={() => setConfirmAction({ period: p, action: 'reopen' })}
                >
                  Reopen
                </Button>
                <Button
                  size="xs"
                  variant="danger"
                  leftIcon={<Lock className="h-3.5 w-3.5" />}
                  onClick={() => setConfirmAction({ period: p, action: 'close' })}
                >
                  Hard Close
                </Button>
              </>
            )}
            {p.status === 'closed' && (
              <Button
                size="xs"
                variant="outline"
                leftIcon={<LockOpen className="h-3.5 w-3.5" />}
                onClick={() => setConfirmAction({ period: p, action: 'reopen' })}
              >
                Reopen
              </Button>
            )}
          </div>
        ) : null,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Fiscal Periods"
        description={`Aligned to business financial year cycle (${activeTenant?.preferences.financialYearStart ?? 'April'} start). Closed periods block all GL postings and automated subledger events.`}
      />

      {error && <AlertBanner variant="danger" title="Error loading periods" message={error} />}

      {loading && periods.length === 0 ? (
        <TableSkeleton />
      ) : (
        <DataTable<FiscalPeriod>
          data={periods}
          columns={columns}
          keyExtractor={(p) => p.id}
        />
      )}

      <ConfirmDialog
        open={Boolean(confirmAction)}
        onClose={() => setConfirmAction(null)}
        onConfirm={handleConfirm}
        loading={acting}
        variant={confirmAction?.action === 'close' ? 'danger' : 'primary'}
        title={
          confirmAction
            ? `${confirmAction.action.replace('-', ' ').toUpperCase()} ${confirmAction.period.name}?`
            : ''
        }
        description={
          confirmAction?.action === 'close'
            ? 'Closing a fiscal period blocks all journal postings, invoices, bills, payments, and inventory postings dated inside it.'
            : confirmAction?.action === 'soft-close'
              ? 'Soft-closing restricts posting to users with period override permission.'
              : 'Reopening allows normal operational and manual journal postings for this period.'
        }
        confirmLabel="Confirm"
      />
    </div>
  );
};
