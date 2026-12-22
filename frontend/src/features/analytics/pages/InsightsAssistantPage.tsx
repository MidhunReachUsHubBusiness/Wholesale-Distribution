import * as React from 'react';
import { Link } from 'react-router-dom';
import { Bot } from 'lucide-react';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { TableSkeleton } from '@/components/ui/Skeleton';
import { fetchBusinessInsights } from '@/features/analytics/slice/analyticsSlice';
import { useTenant } from '@/features/tenants/hooks/useTenant';

export const InsightsAssistantPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId } = useTenant();
  const { insights, loading, error } = useAppSelector((s) => s.analytics);

  React.useEffect(() => {
    if (!activeTenantId) return;
    void dispatch(
      fetchBusinessInsights({
        tenantId: activeTenantId,
        params: { dateFrom: '2026-12-01', dateTo: '2026-12-31' },
      }),
    );
  }, [activeTenantId, dispatch]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="AI-Assisted Business Insights (Deterministic Rules)"
        description="Transparent rule-generated operational alerts backed directly by tenant inventory, AR/AP subledgers, open POs, and automation metrics."
      />

      <AlertBanner
        variant="warning"
        title="Rule-Based Mock Intelligence — No Live LLM Connected"
        message="No external AI model or generative inference endpoint is connected in this frontend phase. Every insight below displays its deterministic rule formula and live numerical evidence."
      />

      {error && <AlertBanner variant="danger" title="Error loading insights" message={error} />}

      {loading && insights.length === 0 ? (
        <TableSkeleton />
      ) : (
        <div className="space-y-4">
          {insights.map((item) => (
            <Card key={item.id}>
              <CardHeader>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <Bot className="h-4 w-4 text-indigo-500" />
                      <Badge
                        variant={
                          item.severity === 'high'
                            ? 'danger'
                            : item.severity === 'medium'
                              ? 'warning'
                              : 'info'
                        }
                      >
                        <span className="capitalize">{item.severity}</span>
                      </Badge>
                      <Badge variant="neutral">Rule Engine (Mock)</Badge>
                    </div>
                    <CardTitle className="mt-2 text-base">{item.title}</CardTitle>
                    <CardDescription className="mt-1">{item.summary}</CardDescription>
                  </div>
                  <Link to={item.drilldownPath}>
                    <Button size="sm" variant="outline">
                      Open Module
                    </Button>
                  </Link>
                </div>
              </CardHeader>
              <CardContent className="space-y-3 text-xs">
                <div className="flex flex-wrap gap-2">
                  {item.supportingMetrics.map((m) => (
                    <div
                      key={m.label}
                      className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 dark:border-zinc-800 dark:bg-zinc-900"
                    >
                      <span className="text-slate-500">{m.label}: </span>
                      <span className="font-mono font-semibold">{m.value}</span>
                    </div>
                  ))}
                </div>
                <p className="text-slate-700 dark:text-zinc-300">
                  <span className="font-semibold">Recommendation:</span> {item.recommendation}
                </p>
                <p className="text-[11px] text-slate-400">
                  <span className="font-semibold">Rule Basis:</span> {item.ruleBasis}
                </p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
};
