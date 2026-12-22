import * as React from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, RotateCcw, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader } from '@/components/common/PageHeader';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { PageSkeleton } from '@/components/feedback/PageSkeleton';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Switch } from '@/components/ui/Switch';
import { Textarea } from '@/components/ui/Textarea';
import { financeService } from '@/features/finance/services/financeService';
import type { JournalEntry } from '@/features/finance/types/accounting';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import type { ApiError } from '@/types/api';
import { formatCurrency, formatDate, formatDateTime } from '@/utils/format';

export const JournalDetailPage: React.FC = () => {
  const { journalId } = useParams<{ journalId: string }>();
  const navigate = useNavigate();
  const { activeTenantId, activeTenant } = useTenant();
  const { can } = usePermission();
  const currency = activeTenant?.preferences.currency ?? 'INR';

  const [journal, setJournal] = React.useState<JournalEntry | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [acting, setActing] = React.useState(false);

  const [reverseOpen, setReverseOpen] = React.useState(false);
  const [reversalDate, setReversalDate] = React.useState('2026-12-22');
  const [reversalReason, setReversalReason] = React.useState('');
  const [allowOverride, setAllowOverride] = React.useState(false);
  const [discardOpen, setDiscardOpen] = React.useState(false);

  const loadJournal = React.useCallback(async () => {
    if (!activeTenantId || !journalId) return;
    setLoading(true);
    setError(null);
    try {
      const data = await financeService.getJournalById(activeTenantId, journalId);
      setJournal(data);
    } catch (err) {
      setError((err as ApiError).message || 'Failed to load journal entry');
    } finally {
      setLoading(false);
    }
  }, [activeTenantId, journalId]);

  React.useEffect(() => {
    void loadJournal();
  }, [loadJournal]);

  const handlePost = async () => {
    if (!activeTenantId || !journal) return;
    setActing(true);
    try {
      const posted = await financeService.postJournal(activeTenantId, journal.id, false);
      setJournal(posted);
      toast.success(`Journal ${posted.journalNumber} posted to General Ledger.`);
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not post journal');
    } finally {
      setActing(false);
    }
  };

  const handleReverse = async () => {
    if (!activeTenantId || !journal) return;
    if (!reversalReason.trim()) {
      toast.error('Reversal reason is required.');
      return;
    }
    setActing(true);
    try {
      const res = await financeService.reverseJournal(activeTenantId, journal.id, {
        reversalDate,
        reason: reversalReason.trim(),
        allowSoftClosedOverride: allowOverride && can('finance.manage_periods'),
      });
      toast.success(`Created reversal journal ${res.reversal.journalNumber}.`);
      setReverseOpen(false);
      setJournal(res.original);
    } catch (err) {
      toast.error((err as ApiError).message || 'Reversal failed');
    } finally {
      setActing(false);
    }
  };

  const handleDiscard = async () => {
    if (!activeTenantId || !journal) return;
    setActing(true);
    try {
      await financeService.discardDraftJournal(activeTenantId, journal.id);
      toast.success(`Discarded draft ${journal.journalNumber}.`);
      navigate('/app/finance/journals');
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not discard draft');
    } finally {
      setActing(false);
    }
  };

  if (loading) return <PageSkeleton />;
  if (error || !journal) {
    return (
      <div className="space-y-4">
        <Link to="/app/finance/journals">
          <Button variant="outline" size="sm" leftIcon={<ArrowLeft className="h-4 w-4" />}>
            Back to Journals
          </Button>
        </Link>
        <AlertBanner variant="danger" title="Journal Unavailable" message={error ?? 'Not found.'} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Journal ${journal.journalNumber}`}
        description={`${journal.periodName} • Entry Date ${formatDate(journal.entryDate)} • Source: ${journal.sourceEventType.replace(/_/g, ' ')}`}
        badge={
          <Badge
            variant={
              journal.status === 'posted'
                ? 'success'
                : journal.status === 'reversed'
                  ? 'warning'
                  : 'neutral'
            }
            dot
          >
            <span className="capitalize">{journal.status}</span>
          </Badge>
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link to="/app/finance/journals">
              <Button variant="outline" size="sm" leftIcon={<ArrowLeft className="h-4 w-4" />}>
                All Journals
              </Button>
            </Link>
            {journal.status === 'draft' && can('finance.create_journal') && (
              <Button
                variant="danger"
                size="sm"
                leftIcon={<Trash2 className="h-4 w-4" />}
                onClick={() => setDiscardOpen(true)}
              >
                Discard Draft
              </Button>
            )}
            {journal.status === 'draft' && can('finance.post_journal') && (
              <Button
                size="sm"
                loading={acting}
                leftIcon={<CheckCircle2 className="h-4 w-4" />}
                onClick={() => void handlePost()}
              >
                Post to GL
              </Button>
            )}
            {journal.status === 'posted' && can('finance.reverse_journal') && (
              <Button
                variant="outline"
                size="sm"
                leftIcon={<RotateCcw className="h-4 w-4" />}
                onClick={() => setReverseOpen(true)}
              >
                Reverse Entry
              </Button>
            )}
          </div>
        }
      />

      {journal.reversedByJournalId && (
        <AlertBanner
          variant="warning"
          title={`Reversed by ${journal.reversedByJournalNumber}`}
          message={journal.reversalReason || 'This journal entry has been offset by a linked reversal.'}
          action={
            <Link to={`/app/finance/journals/${journal.reversedByJournalId}`}>
              <Button size="xs" variant="outline">
                View Reversal
              </Button>
            </Link>
          }
        />
      )}

      {journal.reversedJournalId && (
        <AlertBanner
          variant="info"
          title={`Reversal of ${journal.reversedJournalNumber}`}
          message={journal.reversalReason || 'Linked contra-entry.'}
          action={
            <Link to={`/app/finance/journals/${journal.reversedJournalId}`}>
              <Button size="xs" variant="outline">
                View Original
              </Button>
            </Link>
          }
        />
      )}

      <Card>
        <CardHeader>
          <CardTitle>Double-Entry Lines</CardTitle>
          <CardDescription>
            {journal.memo} {journal.sourceDocumentNumber ? `• Ref: ${journal.sourceDocumentNumber}` : ''}
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-xs uppercase text-slate-500 dark:border-zinc-800 dark:bg-zinc-950/50">
                  <th className="px-4 py-2.5 text-left">#</th>
                  <th className="px-4 py-2.5 text-left">Account</th>
                  <th className="px-4 py-2.5 text-left">Party / Subledger</th>
                  <th className="px-4 py-2.5 text-left">Line Description</th>
                  <th className="px-4 py-2.5 text-right">Debit</th>
                  <th className="px-4 py-2.5 text-right">Credit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                {journal.lines.map((line) => (
                  <tr key={line.id}>
                    <td className="px-4 py-3 font-mono text-xs text-slate-500">
                      {line.lineNumber}
                    </td>
                    <td className="px-4 py-3">
                      <Link
                        to={`/app/finance/ledger?accountId=${line.accountId}`}
                        className="font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                      >
                        <span className="font-mono mr-2">{line.accountCode}</span>
                        {line.accountName}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 dark:text-zinc-300">
                      {line.partyName || '—'}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 dark:text-zinc-300">
                      {line.description || '—'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono">
                      {line.debitMinor > 0 ? formatCurrency(Number(line.debitAmount), currency) : '—'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono">
                      {line.creditMinor > 0 ? formatCurrency(Number(line.creditAmount), currency) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-200 bg-slate-50/70 font-mono font-semibold dark:border-zinc-700 dark:bg-zinc-950/40">
                  <td colSpan={4} className="px-4 py-3 text-right text-xs uppercase text-slate-500">
                    Totals (Idempotency Key: {journal.idempotencyKey})
                  </td>
                  <td className="px-4 py-3 text-right">
                    {formatCurrency(Number(journal.totalDebit), currency)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {formatCurrency(Number(journal.totalCredit), currency)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Audit History</CardTitle>
          <CardDescription>Immutable journal lifecycle log.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {journal.auditTrail.map((evt) => (
            <div
              key={evt.id}
              className="flex flex-col justify-between gap-1 border-b border-slate-100 pb-2.5 last:border-b-0 last:pb-0 sm:flex-row sm:items-center dark:border-zinc-800"
            >
              <div>
                <p className="text-xs font-semibold capitalize text-slate-900 dark:text-zinc-100">
                  {evt.action} • {evt.actorName}
                </p>
                <p className="text-xs text-slate-500">{evt.details}</p>
              </div>
              <span className="font-mono text-[11px] text-slate-400">
                {formatDateTime(evt.timestamp)}
              </span>
            </div>
          ))}
        </CardContent>
      </Card>

      <Modal
        open={reverseOpen}
        onClose={() => setReverseOpen(false)}
        title={`Reverse Journal ${journal.journalNumber}`}
        description="Reversal creates an equal-and-opposite posted entry in an open fiscal period. The original entry stays immutable."
        footer={
          <>
            <Button variant="outline" onClick={() => setReverseOpen(false)}>
              Cancel
            </Button>
            <Button variant="danger" loading={acting} onClick={() => void handleReverse()}>
              Confirm Reversal
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <FormField label="Reversal Posting Date" required>
            <Input
              type="date"
              value={reversalDate}
              onChange={(e) => setReversalDate(e.target.value)}
            />
          </FormField>
          <FormField label="Reversal Reason" required>
            <Textarea
              placeholder="Explain why this posted journal is being reversed..."
              value={reversalReason}
              onChange={(e) => setReversalReason(e.target.value)}
            />
          </FormField>
          {can('finance.manage_periods') && (
            <Switch
              checked={allowOverride}
              onChange={setAllowOverride}
              label="Allow posting into soft-closed period"
            />
          )}
        </div>
      </Modal>

      <ConfirmDialog
        open={discardOpen}
        onClose={() => setDiscardOpen(false)}
        onConfirm={handleDiscard}
        loading={acting}
        title="Discard Draft Journal?"
        description={`Draft ${journal.journalNumber} has not been posted to the ledger and will be permanently removed.`}
        confirmLabel="Discard Draft"
      />
    </div>
  );
};
