import * as React from 'react';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { StatCard } from '@/components/common/StatCard';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { DataTable } from '@/components/ui/Table';
import { Tabs } from '@/components/ui/Tabs';
import { fetchOperationsAnalytics } from '@/features/analytics/slice/analyticsSlice';
import type { AnalyticsMethodologyMeta } from '@/features/analytics/types/analytics';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import { formatCurrency } from '@/utils/format';

type OpTabId =
  | 'sales'
  | 'purchasing'
  | 'inventory'
  | 'warehouses'
  | 'customers'
  | 'suppliers'
  | 'finance';

const MethodologyBox: React.FC<{ meta: AnalyticsMethodologyMeta }> = ({ meta }) => (
  <AlertBanner
    variant="info"
    title="Calculation Definition & Status Rules"
    message={`${meta.formulaNote} | Date Basis: ${meta.dateBasis} | Included: ${meta.includedStatuses.join(', ')}${meta.limitationNote ? ` | Limitation: ${meta.limitationNote}` : ''}`}
  />
);

export const OperationsAnalyticsPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId, activeTenant } = useTenant();
  const currency = activeTenant?.preferences.currency ?? 'INR';

  const { operations, loading, error } = useAppSelector((s) => s.analytics);
  const [tab, setTab] = React.useState<OpTabId>('sales');
  const [dateFrom, setDateFrom] = React.useState('2026-12-01');
  const [dateTo, setDateTo] = React.useState('2026-12-31');

  React.useEffect(() => {
    if (!activeTenantId) return;
    void dispatch(
      fetchOperationsAnalytics({
        tenantId: activeTenantId,
        params: { dateFrom, dateTo },
      }),
    );
  }, [activeTenantId, dateFrom, dateTo, dispatch]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Operational & Financial Analytics"
        description="Domain performance breakdowns derived strictly from posted journals, invoices, orders, GRNs, inventory batches, and delivery tasks."
      />

      {error && <AlertBanner variant="danger" title="Analytics Error" message={error} />}

      <Card>
        <CardContent className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between">
          <Tabs
            activeTab={tab}
            onChange={(id) => setTab(id as OpTabId)}
            className="border-b-0 overflow-x-auto"
            items={[
              { id: 'sales', label: 'Sales' },
              { id: 'purchasing', label: 'Purchasing' },
              { id: 'inventory', label: 'Inventory' },
              { id: 'warehouses', label: 'Warehouses & Delivery' },
              { id: 'customers', label: 'Customers' },
              { id: 'suppliers', label: 'Suppliers' },
              { id: 'finance', label: 'Finance & Margins' },
            ]}
          />
          <div className="flex items-center gap-2 shrink-0">
            <Input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
            <span className="text-xs text-slate-400">to</span>
            <Input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
          </div>
        </CardContent>
      </Card>

      {loading && !operations ? (
        <TableSkeleton />
      ) : !operations ? null : tab === 'sales' ? (
        <div className="space-y-4">
          <MethodologyBox meta={operations.sales.methodology} />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <StatCard label="Booked Orders" value={operations.sales.bookedOrderCount} />
            <StatCard
              label="Booked Value"
              value={formatCurrency(Number(operations.sales.bookedOrderValue), currency)}
            />
            <StatCard
              label="GL Invoiced Revenue"
              value={formatCurrency(Number(operations.sales.invoicedRevenueGl), currency)}
            />
            <StatCard
              label="Avg Order Value"
              value={formatCurrency(Number(operations.sales.averageOrderValue), currency)}
              hint={`Quote Conv: ${operations.sales.quotationConversionRatePercent}%`}
            />
          </div>
          <Card>
            <CardHeader>
              <CardTitle>Top SKUs by Invoiced Taxable Value</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <DataTable
                data={operations.sales.topProducts}
                keyExtractor={(r) => r.productId}
                columns={[
                  { key: 'sku', header: 'SKU', cell: (r) => <span className="font-mono text-xs">{r.sku}</span> },
                  { key: 'name', header: 'Product', cell: (r) => r.productName },
                  { key: 'qty', header: 'Qty Sold', className: 'text-right', cell: (r) => r.quantitySold },
                  {
                    key: 'val',
                    header: 'Invoiced Net',
                    className: 'text-right',
                    cell: (r) => <span className="font-mono">{formatCurrency(Number(r.invoicedNetValue), currency)}</span>,
                  },
                ]}
              />
            </CardContent>
          </Card>
        </div>
      ) : tab === 'purchasing' ? (
        <div className="space-y-4">
          <MethodologyBox meta={operations.purchasing.methodology} />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <StatCard label="Purchase Orders" value={operations.purchasing.poCount} />
            <StatCard
              label="Committed PO Spend"
              value={formatCurrency(Number(operations.purchasing.committedPoSpend), currency)}
            />
            <StatCard
              label="Billed Spend"
              value={formatCurrency(Number(operations.purchasing.billedSpend), currency)}
            />
            <StatCard
              label="GRN Rejection Rate"
              value={`${operations.purchasing.overallRejectionRatePercent}%`}
              hint={`${operations.purchasing.grnAcceptedUnits} acc / ${operations.purchasing.grnRejectedUnits} rej`}
            />
          </div>
          <Card>
            <CardHeader>
              <CardTitle>Spend &amp; Receipts by Supplier</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <DataTable
                data={operations.purchasing.bySupplier}
                keyExtractor={(r) => r.supplierId}
                columns={[
                  { key: 'sup', header: 'Supplier', cell: (r) => r.supplierName },
                  { key: 'pos', header: 'POs', className: 'text-right', cell: (r) => r.poCount },
                  {
                    key: 'comm',
                    header: 'Committed',
                    className: 'text-right',
                    cell: (r) => <span className="font-mono">{formatCurrency(Number(r.committedSpend), currency)}</span>,
                  },
                  {
                    key: 'bill',
                    header: 'Billed',
                    className: 'text-right',
                    cell: (r) => <span className="font-mono">{formatCurrency(Number(r.billedSpend), currency)}</span>,
                  },
                  { key: 'acc', header: 'Accepted Units', className: 'text-right', cell: (r) => r.acceptedQty },
                ]}
              />
            </CardContent>
          </Card>
        </div>
      ) : tab === 'inventory' ? (
        <div className="space-y-4">
          <MethodologyBox meta={operations.inventory.methodology} />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <StatCard label="Tracked SKUs" value={operations.inventory.trackedSkuCount} />
            <StatCard
              label="Total WAC Value"
              value={formatCurrency(Number(operations.inventory.totalWacValuation), currency)}
            />
            <StatCard
              label="Sellable Units"
              value={operations.inventory.sellableUnits}
              hint={`${operations.inventory.reservedUnits} reserved • ${operations.inventory.damagedUnits} damaged`}
            />
            <StatCard
              label="Alerts"
              value={`${operations.inventory.lowStockSkuCount} Low / ${operations.inventory.outOfStockSkuCount} OOS`}
              hint={`${operations.inventory.expiringSoonBatchCount} expiring batches`}
            />
          </div>
          <Card>
            <CardHeader>
              <CardTitle>Valuation by Warehouse</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <DataTable
                data={operations.inventory.byWarehouse}
                keyExtractor={(w) => w.warehouseId}
                columns={[
                  { key: 'wh', header: 'Warehouse', cell: (w) => w.warehouseName },
                  { key: 'avail', header: 'Available', className: 'text-right', cell: (w) => w.availableUnits },
                  { key: 'res', header: 'Reserved', className: 'text-right', cell: (w) => w.reservedUnits },
                  { key: 'dmg', header: 'Damaged', className: 'text-right', cell: (w) => w.damagedUnits },
                  {
                    key: 'val',
                    header: 'WAC Value',
                    className: 'text-right',
                    cell: (w) => <span className="font-mono font-semibold">{formatCurrency(Number(w.wacValuation), currency)}</span>,
                  },
                ]}
              />
            </CardContent>
          </Card>
        </div>
      ) : tab === 'warehouses' ? (
        <div className="space-y-4">
          <MethodologyBox meta={operations.warehousePerformance.methodology} />
          <Card>
            <CardHeader>
              <CardTitle>Warehouse Fulfilment &amp; Delivery SLA</CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <DataTable
                data={operations.warehousePerformance.warehouses}
                keyExtractor={(w) => w.warehouseId}
                columns={[
                  { key: 'wh', header: 'Warehouse', cell: (w) => w.warehouseName },
                  {
                    key: 'pick',
                    header: 'Picking Completed',
                    className: 'text-right',
                    cell: (w) => `${w.pickingCompletedCount} / ${w.pickingListsTotal}`,
                  },
                  {
                    key: 'hrs',
                    header: 'Avg Pick Hrs',
                    className: 'text-right',
                    cell: (w) => `${w.avgPickingHours}h`,
                  },
                  { key: 'dsp', header: 'Dispatches', className: 'text-right', cell: (w) => w.dispatchesTotal },
                  {
                    key: 'dlv',
                    header: 'Deliveries Done',
                    className: 'text-right',
                    cell: (w) => `${w.deliveriesCompleted} / ${w.deliveriesTotal}`,
                  },
                  {
                    key: 'rate',
                    header: 'Completion Rate',
                    className: 'text-right',
                    cell: (w) => <span className="font-mono font-semibold">{w.deliveryCompletionRatePercent}%</span>,
                  },
                ]}
              />
            </CardContent>
          </Card>
        </div>
      ) : tab === 'customers' ? (
        <div className="space-y-4">
          <MethodologyBox meta={operations.customers.methodology} />
          <Card>
            <CardContent className="p-0">
              <DataTable
                data={operations.customers.customers}
                keyExtractor={(c) => c.customerId}
                columns={[
                  { key: 'cust', header: 'Customer', cell: (c) => `${c.customerName} (${c.customerGroup})` },
                  { key: 'ord', header: 'Orders', className: 'text-right', cell: (c) => c.ordersCount },
                  {
                    key: 'inv',
                    header: 'Invoiced',
                    className: 'text-right',
                    cell: (c) => <span className="font-mono">{formatCurrency(Number(c.invoicedTotal), currency)}</span>,
                  },
                  {
                    key: 'col',
                    header: 'Collected',
                    className: 'text-right',
                    cell: (c) => <span className="font-mono">{formatCurrency(Number(c.collectedTotal), currency)}</span>,
                  },
                  {
                    key: 'out',
                    header: 'AR Balance',
                    className: 'text-right',
                    cell: (c) => <span className="font-mono font-semibold">{formatCurrency(Number(c.outstandingBalance), currency)}</span>,
                  },
                  {
                    key: 'util',
                    header: 'Credit Util',
                    className: 'text-right',
                    cell: (c) => (
                      <Badge variant={c.creditUtilizationPercent >= 80 ? 'danger' : 'neutral'}>
                        {c.creditUtilizationPercent}%
                      </Badge>
                    ),
                  },
                ]}
              />
            </CardContent>
          </Card>
        </div>
      ) : tab === 'suppliers' ? (
        <div className="space-y-4">
          <MethodologyBox meta={operations.suppliers.methodology} />
          <Card>
            <CardContent className="p-0">
              <DataTable
                data={operations.suppliers.suppliers}
                keyExtractor={(s) => s.supplierId}
                columns={[
                  { key: 'sup', header: 'Supplier', cell: (s) => s.supplierName },
                  { key: 'po', header: 'POs / GRNs', className: 'text-right', cell: (s) => `${s.poCount} / ${s.grnCount}` },
                  { key: 'otd', header: 'On-Time GRN %', className: 'text-right', cell: (s) => `${s.onTimeRatePercent}%` },
                  { key: 'qual', header: 'Quality Accept %', className: 'text-right', cell: (s) => `${s.qualityAcceptRatePercent}%` },
                  { key: 'fill', header: 'Fill Rate %', className: 'text-right', cell: (s) => `${s.fillRatePercent}%` },
                  {
                    key: 'ap',
                    header: 'AP Balance',
                    className: 'text-right',
                    cell: (s) => <span className="font-mono">{formatCurrency(Number(s.outstandingPayable), currency)}</span>,
                  },
                ]}
              />
            </CardContent>
          </Card>
        </div>
      ) : (
        <div className="space-y-4">
          <MethodologyBox meta={operations.profitability.methodology} />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <StatCard
              label="GL Revenue"
              value={formatCurrency(Number(operations.financial.revenueGl), currency)}
              hint={`Gross Margin: ${operations.financial.grossMarginPercent}%`}
            />
            <StatCard
              label="GL Net Profit"
              value={formatCurrency(Number(operations.financial.netProfitGl), currency)}
              hint={`Net Margin: ${operations.financial.netMarginPercent}%`}
            />
            <StatCard
              label="Net Cash Flow Change"
              value={formatCurrency(Number(operations.financial.netCashChangePeriod), currency)}
              hint={`Cash Balance: ${formatCurrency(Number(operations.financial.cashBalance), currency)}`}
            />
            <StatCard
              label="Product Est. Margin"
              value={`${operations.profitability.overallMarginPercent}%`}
              hint={formatCurrency(Number(operations.profitability.totalEstimatedGrossMargin), currency)}
            />
          </div>
          <Card>
            <CardHeader>
              <CardTitle>Product-Level Profitability (Invoiced Net vs Applicable WAC)</CardTitle>
              <CardDescription>{operations.profitability.methodology.limitationNote}</CardDescription>
            </CardHeader>
            <CardContent className="p-0">
              <DataTable
                data={operations.profitability.products}
                keyExtractor={(p) => p.productId}
                columns={[
                  { key: 'sku', header: 'SKU', cell: (p) => <span className="font-mono text-xs">{p.sku}</span> },
                  { key: 'name', header: 'Product', cell: (p) => p.productName },
                  { key: 'qty', header: 'Invoiced Qty', className: 'text-right', cell: (p) => p.invoicedQty },
                  {
                    key: 'rev',
                    header: 'Net Invoiced',
                    className: 'text-right',
                    cell: (p) => <span className="font-mono">{formatCurrency(Number(p.netInvoicedRevenue), currency)}</span>,
                  },
                  {
                    key: 'wac',
                    header: 'Est. WAC Cost',
                    className: 'text-right',
                    cell: (p) => <span className="font-mono">{formatCurrency(Number(p.totalWacCost), currency)}</span>,
                  },
                  {
                    key: 'margin',
                    header: 'Margin (%)',
                    className: 'text-right',
                    cell: (p) => (
                      <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                        {formatCurrency(Number(p.grossMargin), currency)} ({p.marginPercent}%)
                      </span>
                    ),
                  },
                ]}
              />
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
};
