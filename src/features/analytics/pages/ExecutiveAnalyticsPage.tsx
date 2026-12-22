import * as React from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  BarChart3,
  Bot,
  FileSpreadsheet,
  TrendingUp,
} from 'lucide-react';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { StatCard } from '@/components/common/StatCard';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { PageSkeleton } from '@/components/feedback/PageSkeleton';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { fetchExecutiveAnalytics } from '@/features/analytics/slice/analyticsSlice';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import { formatCurrency } from '@/utils/format';

export const ExecutiveAnalyticsPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId, activeTenant } = useTenant();
  const { can } = usePermission();
  const currency = activeTenant?.preferences.currency ?? 'INR';

  const { executive, loading, error } = useAppSelector((s) => s.analytics);
  const [dateFrom, setDateFrom] = React.useState('2026-12-01');
  const [dateTo, setDateTo] = React.useState('2026-12-31');

  React.useEffect(() => {
    if (!activeTenantId) return;
    void dispatch(
      fetchExecutiveAnalytics({
        tenantId: activeTenantId,
        params: { dateFrom, dateTo },
      }),
    );
  }, [activeTenantId, dateFrom, dateTo, dispatch]);

  if (loading && !executive) return <PageSkeleton />;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Executive Business Intelligence"
        description="Tenant-scoped executive metrics synthesized directly from posted Phase 4 General Ledger entries, Sales/Purchasing operations, WAC Inventory, and Phase 5 Logistics & Automation."
        actions={
          <div className="flex flex-wrap gap-2">
            <Link to="/app/analytics/operations">
              <Button size="sm" variant="outline" leftIcon={<BarChart3 className="h-4 w-4" />}>
                Detailed Reports
              </Button>
            </Link>
            {can('analytics.view_forecasting') && (
              <Link to="/app/analytics/forecasting">
                <Button size="sm" variant="outline" leftIcon={<TrendingUp className="h-4 w-4" />}>
                  Reorder Forecast
                </Button>
              </Link>
            )}
            {can('analytics.build_reports') && (
              <Link to="/app/analytics/reports">
                <Button size="sm" leftIcon={<FileSpreadsheet className="h-4 w-4" />}>
                  Report Builder
                </Button>
              </Link>
            )}
          </div>
        }
      />

      {error && <AlertBanner variant="danger" title="Analytics Error" message={error} />}

      <Card>
        <CardContent className="flex flex-col gap-3 p-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-zinc-400">
            <Badge variant="neutral">TZ: {executive?.timezone ?? activeTenant?.preferences.timezone}</Badge>
            <Badge variant="neutral">Currency: {currency}</Badge>
            <span>{executive?.methodology.dateBasis}</span>
          </div>
          <div className="flex items-center gap-2">
            <Input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} aria-label="From date" />
            <span className="text-xs text-slate-400">to</span>
            <Input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} aria-label="To date" />
          </div>
        </CardContent>
      </Card>

      {executive && (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label="GL Recognized Revenue"
              value={formatCurrency(Number(executive.kpis.glRecognizedRevenue), currency)}
              hint={`Gross Margin: ${executive.kpis.glGrossMarginPercent}%`}
            />
            <StatCard
              label="GL Net Profit"
              value={formatCurrency(Number(executive.kpis.glNetProfit), currency)}
              hint={`Net Margin: ${executive.kpis.glNetMarginPercent}%`}
            />
            <StatCard
              label="Cash & Bank Balance"
              value={formatCurrency(Number(executive.kpis.cashAndBankBalance), currency)}
              hint={`AR: ${formatCurrency(Number(executive.kpis.accountsReceivableControl), currency)} • AP: ${formatCurrency(Number(executive.kpis.accountsPayableControl), currency)}`}
            />
            <StatCard
              label="Physical Inventory (WAC)"
              value={formatCurrency(Number(executive.kpis.inventoryValuationWac), currency)}
              hint="Ties to GL 1300 Inventory Control"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              label="Booked Sales Orders"
              value={formatCurrency(Number(executive.kpis.bookedSalesOrderValue), currency)}
              hint="Non-cancelled orders in window"
            />
            <StatCard
              label="Booked Purchase Orders"
              value={formatCurrency(Number(executive.kpis.bookedPurchaseOrderValue), currency)}
              hint="Non-cancelled POs in window"
            />
            <StatCard
              label="Delivery Completion Rate"
              value={`${executive.kpis.deliveryOnTimeCompletionPercent}%`}
              hint={`${executive.kpis.totalDeliveriesEvaluated} scheduled deliveries`}
            />
            <StatCard
              label="Automation Success Rate"
              value={`${executive.kpis.automationSuccessRatePercent}%`}
              hint="Non-cancelled workflow executions"
            />
          </div>

          <AlertBanner
            variant="info"
            title="Metric Methodology & Scope"
            message={`${executive.methodology.formulaNote} ${executive.methodology.limitationNote ?? ''}`}
          />

          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <Bot className="h-4 w-4 text-indigo-500" />
                    Deterministic Rule-Based Insights
                  </CardTitle>
                  <CardDescription>
                    Mock rule-based signals grounded in current tenant data (no live LLM provider).
                  </CardDescription>
                </div>
                <Link to="/app/analytics/insights">
                  <Button size="xs" variant="ghost" rightIcon={<ArrowRight className="h-3.5 w-3.5" />}>
                    View All
                  </Button>
                </Link>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {executive.topInsights.length === 0 ? (
                <p className="text-xs text-slate-400">No priority alerts triggered in the current period.</p>
              ) : (
                executive.topInsights.map((ins) => (
                  <div
                    key={ins.id}
                    className="flex flex-col justify-between gap-2 rounded-lg border border-slate-100 p-3 sm:flex-row sm:items-center dark:border-zinc-800"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <Badge
                          variant={
                            ins.severity === 'high'
                              ? 'danger'
                              : ins.severity === 'medium'
                                ? 'warning'
                                : 'info'
                          }
                        >
                          {ins.severity}
                        </Badge>
                        <p className="text-sm font-medium">{ins.title}</p>
                      </div>
                      <p className="mt-1 text-xs text-slate-500">{ins.summary}</p>
                    </div>
                    <Link to={ins.drilldownPath}>
                      <Button size="xs" variant="outline">
                        Inspect
                      </Button>
                    </Link>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
};
