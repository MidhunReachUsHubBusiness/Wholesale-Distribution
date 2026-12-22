import * as React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Boxes, Calculator, RefreshCw, ShoppingCart } from 'lucide-react';
import { toast } from 'sonner';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { StatCard } from '@/components/common/StatCard';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { PageSkeleton } from '@/components/feedback/PageSkeleton';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { fetchDemandForecasting } from '@/features/analytics/slice/analyticsSlice';
import type { DemandReorderRow } from '@/features/analytics/types/analytics';
import { inventoryService } from '@/features/inventory/services/inventoryService';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import type { ApiError } from '@/types/api';

const URGENCY_BADGE: Record<
  DemandReorderRow['urgency'],
  { label: string; variant: 'danger' | 'warning' | 'success' | 'neutral' }
> = {
  critical: { label: 'Critical', variant: 'danger' },
  reorder_now: { label: 'Reorder Now', variant: 'warning' },
  adequate: { label: 'Adequate', variant: 'success' },
  no_movement: { label: 'No Movement', variant: 'neutral' },
};

const CONFIDENCE_BADGE: Record<
  DemandReorderRow['confidenceLevel'],
  { label: string; variant: 'neutral' | 'info' | 'warning' }
> = {
  moderate: { label: 'Moderate Sample', variant: 'info' },
  low_limited_history: { label: 'Limited History', variant: 'warning' },
  insufficient_history: { label: 'No History', variant: 'neutral' },
};

export const ForecastingReorderPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId } = useTenant();
  const { can } = usePermission();

  const { forecasting, loading, error } = useAppSelector((s) => s.analytics);

  const [asOfDate, setAsOfDate] = React.useState('2026-12-31');
  const [lookbackDays, setLookbackDays] = React.useState(30);
  const [targetCoverDays, setTargetCoverDays] = React.useState(21);
  const [urgencyFilter, setUrgencyFilter] = React.useState<'all' | DemandReorderRow['urgency']>('all');
  const [search, setSearch] = React.useState('');
  const [submittingKey, setSubmittingKey] = React.useState<string | null>(null);
  const [createdPrByKey, setCreatedPrByKey] = React.useState<Record<string, string>>({});

  const loadForecast = React.useCallback(() => {
    if (!activeTenantId) return;
    void dispatch(
      fetchDemandForecasting({
        tenantId: activeTenantId,
        params: {
          asOfDate,
          lookbackDays,
          targetCoverDays,
        },
      }),
    );
  }, [activeTenantId, asOfDate, dispatch, lookbackDays, targetCoverDays]);

  React.useEffect(() => {
    loadForecast();
  }, [loadForecast]);

  const rows = forecasting?.rows ?? [];

  const filteredRows = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (urgencyFilter !== 'all' && row.urgency !== urgencyFilter) return false;
      if (!q) return true;
      return (
        row.sku.toLowerCase().includes(q) ||
        row.productName.toLowerCase().includes(q) ||
        row.warehouseName.toLowerCase().includes(q) ||
        (row.preferredSupplierName ?? '').toLowerCase().includes(q)
      );
    });
  }, [rows, search, urgencyFilter]);

  const summary = React.useMemo(() => {
    let critical = 0;
    let reorderNow = 0;
    let totalUnits = 0;
    for (const r of rows) {
      if (r.urgency === 'critical') critical += 1;
      if (r.urgency === 'reorder_now') reorderNow += 1;
      totalUnits += r.recommendedOrderQty;
    }
    return {
      evaluated: rows.length,
      critical,
      reorderNow,
      totalUnits,
    };
  }, [rows]);

  const handleRaiseRequisition = async (row: DemandReorderRow) => {
    if (!activeTenantId) return;
    const rowKey = `${row.productId}:${row.warehouseId}`;
    if (row.recommendedOrderQty <= 0) return;

    setSubmittingKey(rowKey);
    try {
      const pr = await inventoryService.createPurchaseRequisition(activeTenantId, {
        productId: row.productId,
        warehouseId: row.warehouseId,
        requestedQuantity: row.recommendedOrderQty,
        notes: `Generated from Phase 6 deterministic run-rate reorder recommendation (As of ${asOfDate}, lookback ${lookbackDays}d, target cover ${targetCoverDays}d, avg daily demand ${row.avgDailyDemand}).`,
      });
      setCreatedPrByKey((prev) => ({ ...prev, [rowKey]: pr.requisitionNumber }));
      toast.success(`Created Purchase Requisition ${pr.requisitionNumber} for ${row.sku}`);
    } catch (err) {
      const apiErr = err as ApiError;
      toast.error(apiErr.message ?? 'Could not create purchase requisition.');
    } finally {
      setSubmittingKey(null);
    }
  };

  if (loading && !forecasting) return <PageSkeleton />;

  const columns: TableColumn<DemandReorderRow>[] = [
    {
      key: 'product',
      header: 'Product & Warehouse',
      cell: (r) => (
        <div>
          <div className="font-medium text-slate-900 dark:text-zinc-100">{r.productName}</div>
          <div className="text-xs text-slate-500">
            SKU: {r.sku} • {r.warehouseName}
          </div>
          {r.preferredSupplierName && (
            <div className="text-xs text-slate-500">Preferred: {r.preferredSupplierName}</div>
          )}
        </div>
      ),
    },
    {
      key: 'demand',
      header: 'Observed Run-Rate',
      cell: (r) => (
        <div className="space-y-0.5 text-xs">
          <div className="font-semibold text-slate-900 dark:text-zinc-100">
            {r.avgDailyDemand} {r.unitName}/day
          </div>
          <div className="text-slate-500">
            {r.observedOutwardUnits} outward over {r.activeHistoryDays} active days
          </div>
        </div>
      ),
    },
    {
      key: 'stock',
      header: 'Available / Reserved / On Order',
      cell: (r) => (
        <div className="space-y-0.5 text-xs">
          <div>
            Avail: <span className="font-medium">{r.availableStock}</span> • Res:{' '}
            <span>{r.reservedStock}</span>
          </div>
          <div className="text-slate-500">
            Incoming On-Order: <span className="font-medium">{r.incomingOnOrderQty}</span> • Min Lv:{' '}
            {r.reorderLevel}
          </div>
        </div>
      ),
    },
    {
      key: 'cover',
      header: 'Days of Cover',
      cell: (r) => (
        <span className="text-sm font-medium text-slate-800 dark:text-zinc-200">
          {r.daysOfCover === null ? '∞ (No Outward)' : `${r.daysOfCover} d`}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status & Confidence',
      cell: (r) => {
        const u = URGENCY_BADGE[r.urgency];
        const c = CONFIDENCE_BADGE[r.confidenceLevel];
        return (
          <div className="flex flex-col items-start gap-1">
            <Badge variant={u.variant}>{u.label}</Badge>
            <Badge variant={c.variant}>{c.label}</Badge>
          </div>
        );
      },
    },
    {
      key: 'recommend',
      header: 'Recommended Order',
      cell: (r) => {
        const rowKey = `${r.productId}:${r.warehouseId}`;
        const existingPr = createdPrByKey[rowKey];
        return (
          <div className="flex flex-col items-start gap-1.5">
            <span className="text-sm font-bold text-slate-900 dark:text-zinc-100">
              {r.recommendedOrderQty > 0 ? `${r.recommendedOrderQty} ${r.unitName}` : '0 (No Reorder)'}
            </span>
            {existingPr ? (
              <Badge variant="success">Raised {existingPr}</Badge>
            ) : (
              r.recommendedOrderQty > 0 &&
              can('inventory.create_requisition') && (
                <Button
                  size="sm"
                  variant="outline"
                  loading={submittingKey === rowKey}
                  leftIcon={<ShoppingCart className="h-3.5 w-3.5" />}
                  onClick={() => void handleRaiseRequisition(r)}
                >
                  Create Requisition
                </Button>
              )
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Demand Run-Rate & Reorder Recommendations"
        description="Transparent deterministic run-rate consumption model and net-available inventory cover planner across tenant warehouses."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link to="/app/purchasing/requisitions">
              <Button size="sm" variant="outline" rightIcon={<ArrowRight className="h-4 w-4" />}>
                View Requisitions
              </Button>
            </Link>
            <Button
              size="sm"
              variant="outline"
              leftIcon={<RefreshCw className="h-4 w-4" />}
              onClick={loadForecast}
            >
              Recalculate
            </Button>
          </div>
        }
      />

      {error && <AlertBanner variant="danger" title="Forecasting Error" message={error} />}

      <AlertBanner
        variant="warning"
        title="Deterministic Run-Rate Model (No ML / Probabilistic AI)"
        message={
          forecasting?.methodology
            ? `${forecasting.methodology.formulaNote} ${forecasting.methodology.limitationNote ?? ''}`
            : 'Calculates outward stock movement average over the configured lookback window. Seasonality, supplier lead-time variance, and machine learning forecasting require historical multi-quarter backend data.'
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="SKU-Warehouse Pairs"
          value={String(summary.evaluated)}
          hint="Evaluated in selected horizon"
          icon={<Boxes className="h-5 w-5" />}
        />
        <StatCard
          label="Critical Cover"
          value={String(summary.critical)}
          hint="Available = 0 or <= 5 days cover"
          icon={<Calculator className="h-5 w-5 text-red-600" />}
        />
        <StatCard
          label="Reorder Recommended"
          value={String(summary.reorderNow)}
          hint={`Cover below ${targetCoverDays}-day target`}
          icon={<ShoppingCart className="h-5 w-5 text-amber-600" />}
        />
        <StatCard
          label="Total Recommended Units"
          value={String(summary.totalUnits)}
          hint="Net after available & open PO supply"
          icon={<RefreshCw className="h-5 w-5 text-brand-600" />}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Planning Horizon Parameters</CardTitle>
          <CardDescription>
            Adjust lookback window ({lookbackDays} days ending {asOfDate}) and target days of
            inventory cover ({targetCoverDays} days). Lookback start:{' '}
            {forecasting?.lookbackStart ?? '—'}.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-4 md:grid-cols-5">
          <FormField label="As-Of Date" htmlFor="forecast-as-of">
            <Input
              id="forecast-as-of"
              type="date"
              value={asOfDate}
              onChange={(e) => setAsOfDate(e.target.value)}
            />
          </FormField>
          <FormField label="Lookback Days" htmlFor="forecast-lookback">
            <Input
              id="forecast-lookback"
              type="number"
              min={7}
              max={365}
              value={lookbackDays}
              onChange={(e) => setLookbackDays(Math.max(1, Number(e.target.value) || 30))}
            />
          </FormField>
          <FormField label="Target Cover Days" htmlFor="forecast-cover">
            <Input
              id="forecast-cover"
              type="number"
              min={1}
              max={180}
              value={targetCoverDays}
              onChange={(e) => setTargetCoverDays(Math.max(1, Number(e.target.value) || 21))}
            />
          </FormField>
          <FormField label="Urgency Filter" htmlFor="forecast-urgency">
            <Select
              id="forecast-urgency"
              value={urgencyFilter}
              onChange={(e) =>
                setUrgencyFilter(e.target.value as 'all' | DemandReorderRow['urgency'])
              }
            >
              <option value="all">All Urgencies</option>
              <option value="critical">Critical</option>
              <option value="reorder_now">Reorder Now</option>
              <option value="adequate">Adequate</option>
              <option value="no_movement">No Movement</option>
            </Select>
          </FormField>
          <FormField label="Search SKU / Warehouse" htmlFor="forecast-search">
            <Input
              id="forecast-search"
              placeholder="SKU, name, warehouse..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </FormField>
        </CardContent>
      </Card>

      <DataTable
        columns={columns}
        data={filteredRows}
        keyExtractor={(r) => `${r.productId}:${r.warehouseId}`}
        emptyState={
          <EmptyState
            title="No inventory records match this filter"
            description="Try changing the urgency filter or planning window."
          />
        }
      />
    </div>
  );
};
