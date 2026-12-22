import * as React from 'react';
import { Printer } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { formatCurrency } from '@/utils/format';

export interface PrintableLineColumn {
  sku?: string;
  name: string;
  hsnCode?: string;
  quantity: number;
  unit: string;
  unitPrice?: number;
  discountAmount?: number;
  gstRate?: number;
  taxAmount?: number;
  lineTotal?: number;
  extraNote?: string;
}

export interface PrintableDocumentParty {
  title: string;
  name: string;
  gstin?: string;
  address: string;
  contact?: string;
}

export interface PrintableDocumentData {
  documentType:
    | 'PURCHASE ORDER'
    | 'QUOTATION'
    | 'SALES ORDER'
    | 'TAX INVOICE'
    | 'GOODS RECEIPT NOTE'
    | 'PACKING SLIP'
    | 'DELIVERY CHALLAN'
    | 'CREDIT NOTE'
    | 'DEBIT NOTE';
  referenceNumber: string;
  statusLabel: string;
  issueDate: string;
  dueDateOrValidUntil?: string;
  dueDateLabel?: string;
  companyName: string;
  companyGstin?: string;
  companyAddress: string;
  companyContact?: string;
  leftParty: PrintableDocumentParty;
  rightParty?: PrintableDocumentParty;
  metaFields?: Array<{ label: string; value: string }>;
  currency?: string;
  hideFinancials?: boolean;
  lines: PrintableLineColumn[];
  subtotal?: number;
  discountTotal?: number;
  additionalCharges?: number;
  taxableValue?: number;
  cgstTotal?: number;
  sgstTotal?: number;
  igstTotal?: number;
  roundOff?: number;
  grandTotal?: number;
  notes?: string;
  terms?: string;
  disclaimer?: string;
}

interface PrintableDocumentModalProps {
  open: boolean;
  onClose: () => void;
  document: PrintableDocumentData | null;
}

export const PrintableDocumentModal: React.FC<PrintableDocumentModalProps> = ({
  open,
  onClose,
  document,
}) => {
  if (!document) return null;
  const currency = document.currency ?? 'INR';

  const handlePrint = () => {
    window.print();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`${document.documentType} — ${document.referenceNumber}`}
      description="Print-ready enterprise trade document preview."
      size="xl"
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose}>
            Close
          </Button>
          <Button size="sm" leftIcon={<Printer className="h-4 w-4" />} onClick={handlePrint}>
            Print / Save PDF
          </Button>
        </>
      }
    >
      <div
        id="printable-document-sheet"
        className="rounded-lg border border-slate-200 bg-white p-6 text-slate-900 shadow-xs dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
      >
        {/* Header */}
        <div className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-5 sm:flex-row dark:border-zinc-800">
          <div className="space-y-1">
            <p className="text-base font-bold tracking-tight text-slate-900 dark:text-zinc-100">
              {document.companyName}
            </p>
            <p className="max-w-md text-xs text-slate-600 dark:text-zinc-400">
              {document.companyAddress}
            </p>
            {document.companyGstin && (
              <p className="font-mono text-xs text-slate-700 dark:text-zinc-300">
                GSTIN: {document.companyGstin}
              </p>
            )}
            {document.companyContact && (
              <p className="text-xs text-slate-500 dark:text-zinc-400">{document.companyContact}</p>
            )}
          </div>
          <div className="text-left sm:text-right">
            <p className="text-[11px] font-semibold tracking-wider text-indigo-600 uppercase dark:text-indigo-400">
              {document.documentType}
            </p>
            <p className="mt-0.5 font-mono text-lg font-bold text-slate-900 dark:text-zinc-100">
              {document.referenceNumber}
            </p>
            <div className="mt-1.5 flex items-center gap-2 sm:justify-end">
              <Badge variant="info">{document.statusLabel}</Badge>
            </div>
            <p className="mt-2 text-xs text-slate-600 dark:text-zinc-400">
              Date: <span className="font-medium text-slate-900 dark:text-zinc-200">{document.issueDate}</span>
            </p>
            {document.dueDateOrValidUntil && (
              <p className="text-xs text-slate-600 dark:text-zinc-400">
                {document.dueDateLabel ?? 'Due / Valid Until'}:{' '}
                <span className="font-medium text-slate-900 dark:text-zinc-200">
                  {document.dueDateOrValidUntil}
                </span>
              </p>
            )}
          </div>
        </div>

        {/* Party Grid */}
        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="rounded-md border border-slate-200 bg-slate-50/60 p-3.5 text-xs dark:border-zinc-800 dark:bg-zinc-900/40">
            <p className="text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
              {document.leftParty.title}
            </p>
            <p className="mt-1 font-semibold text-slate-900 dark:text-zinc-100">
              {document.leftParty.name}
            </p>
            <p className="mt-0.5 text-slate-600 dark:text-zinc-400">{document.leftParty.address}</p>
            {document.leftParty.gstin && (
              <p className="mt-1 font-mono text-[11px] text-slate-700 dark:text-zinc-300">
                GSTIN: {document.leftParty.gstin}
              </p>
            )}
            {document.leftParty.contact && (
              <p className="mt-0.5 text-slate-500">{document.leftParty.contact}</p>
            )}
          </div>

          {document.rightParty && (
            <div className="rounded-md border border-slate-200 bg-slate-50/60 p-3.5 text-xs dark:border-zinc-800 dark:bg-zinc-900/40">
              <p className="text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
                {document.rightParty.title}
              </p>
              <p className="mt-1 font-semibold text-slate-900 dark:text-zinc-100">
                {document.rightParty.name}
              </p>
              <p className="mt-0.5 text-slate-600 dark:text-zinc-400">{document.rightParty.address}</p>
              {document.rightParty.gstin && (
                <p className="mt-1 font-mono text-[11px] text-slate-700 dark:text-zinc-300">
                  GSTIN: {document.rightParty.gstin}
                </p>
              )}
              {document.rightParty.contact && (
                <p className="mt-0.5 text-slate-500">{document.rightParty.contact}</p>
              )}
            </div>
          )}
        </div>

        {/* Optional Metadata Strip */}
        {document.metaFields && document.metaFields.length > 0 && (
          <div className="mt-4 grid grid-cols-2 gap-3 rounded-md border border-slate-200 px-3.5 py-2.5 text-xs sm:grid-cols-4 dark:border-zinc-800">
            {document.metaFields.map((field) => (
              <div key={field.label}>
                <p className="text-[10px] text-slate-500 uppercase">{field.label}</p>
                <p className="font-medium text-slate-900 dark:text-zinc-100">{field.value}</p>
              </div>
            ))}
          </div>
        )}

        {/* Line Items */}
        <div className="mt-5 overflow-x-auto rounded-md border border-slate-200 dark:border-zinc-800">
          <table className="w-full border-collapse text-left text-xs">
            <thead className="bg-slate-50 text-[11px] font-semibold text-slate-600 uppercase dark:bg-zinc-900 dark:text-zinc-400">
              <tr>
                <th className="px-3 py-2">#</th>
                <th className="px-3 py-2">Item &amp; SKU</th>
                <th className="px-3 py-2">HSN/Info</th>
                <th className="px-3 py-2 text-right">Qty</th>
                {!document.hideFinancials && (
                  <>
                    <th className="px-3 py-2 text-right">Rate</th>
                    <th className="px-3 py-2 text-right">Disc.</th>
                    <th className="px-3 py-2 text-right">GST</th>
                    <th className="px-3 py-2 text-right">Amount</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
              {document.lines.map((line, idx) => (
                <tr key={`${line.name}-${idx}`}>
                  <td className="px-3 py-2 text-slate-500">{idx + 1}</td>
                  <td className="px-3 py-2">
                    <p className="font-medium text-slate-900 dark:text-zinc-100">{line.name}</p>
                    {line.sku && <p className="font-mono text-[10px] text-slate-500">{line.sku}</p>}
                    {line.extraNote && (
                      <p className="text-[11px] text-slate-500">{line.extraNote}</p>
                    )}
                  </td>
                  <td className="px-3 py-2 font-mono text-[11px] text-slate-600 dark:text-zinc-400">
                    {line.hsnCode || '—'}
                  </td>
                  <td className="px-3 py-2 text-right font-medium tabular-nums">
                    {line.quantity} {line.unit}
                  </td>
                  {!document.hideFinancials && (
                    <>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {formatCurrency(line.unitPrice ?? 0, currency)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums text-slate-600 dark:text-zinc-400">
                        {formatCurrency(line.discountAmount ?? 0, currency)}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {line.gstRate ?? 0}%
                      </td>
                      <td className="px-3 py-2 text-right font-semibold tabular-nums">
                        {formatCurrency(line.lineTotal ?? 0, currency)}
                      </td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Totals & Notes */}
        <div className="mt-5 grid grid-cols-1 gap-5 sm:grid-cols-2">
          <div className="space-y-3 text-xs">
            {document.notes && (
              <div>
                <p className="text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
                  Notes
                </p>
                <p className="mt-0.5 text-slate-600 dark:text-zinc-400">{document.notes}</p>
              </div>
            )}
            {document.terms && (
              <div>
                <p className="text-[10px] font-semibold tracking-wider text-slate-500 uppercase">
                  Terms &amp; Conditions
                </p>
                <p className="mt-0.5 text-slate-600 dark:text-zinc-400">{document.terms}</p>
              </div>
            )}
            {document.disclaimer && (
              <p className="rounded bg-slate-100 px-2.5 py-1.5 text-[11px] text-slate-500 dark:bg-zinc-900 dark:text-zinc-400">
                {document.disclaimer}
              </p>
            )}
          </div>

          {!document.hideFinancials && (
            <div className="rounded-md border border-slate-200 p-3.5 text-xs dark:border-zinc-800">
              <div className="space-y-1.5">
                {document.subtotal !== undefined && (
                  <SummaryLine label="Gross Subtotal" value={formatCurrency(document.subtotal, currency)} />
                )}
                {(document.discountTotal ?? 0) > 0 && (
                  <SummaryLine
                    label="Discount"
                    value={`-${formatCurrency(document.discountTotal ?? 0, currency)}`}
                  />
                )}
                {(document.additionalCharges ?? 0) > 0 && (
                  <SummaryLine
                    label="Additional Charges"
                    value={formatCurrency(document.additionalCharges ?? 0, currency)}
                  />
                )}
                {document.taxableValue !== undefined && (
                  <SummaryLine
                    label="Taxable Value"
                    value={formatCurrency(document.taxableValue, currency)}
                  />
                )}
                {(document.cgstTotal ?? 0) > 0 && (
                  <SummaryLine label="CGST" value={formatCurrency(document.cgstTotal ?? 0, currency)} />
                )}
                {(document.sgstTotal ?? 0) > 0 && (
                  <SummaryLine label="SGST" value={formatCurrency(document.sgstTotal ?? 0, currency)} />
                )}
                {(document.igstTotal ?? 0) > 0 && (
                  <SummaryLine label="IGST" value={formatCurrency(document.igstTotal ?? 0, currency)} />
                )}
                {document.roundOff !== undefined && document.roundOff !== 0 && (
                  <SummaryLine label="Round Off" value={formatCurrency(document.roundOff, currency)} />
                )}
                <div className="mt-2 flex items-center justify-between border-t border-slate-200 pt-2 text-sm font-bold text-slate-900 dark:border-zinc-800 dark:text-zinc-100">
                  <span>Grand Total</span>
                  <span className="tabular-nums">
                    {formatCurrency(document.grandTotal ?? 0, currency)}
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer Signature */}
        <div className="mt-8 flex items-end justify-between border-t border-slate-200 pt-4 text-[11px] text-slate-500 dark:border-zinc-800">
          <span>Generated by Vantix ERP (Phase 3 Mock Workflow Preview)</span>
          <div className="text-right">
            <p className="font-medium text-slate-700 dark:text-zinc-300">Authorized Signatory</p>
            <p className="mt-4 border-t border-dashed border-slate-300 pt-1 dark:border-zinc-700">
              {document.companyName}
            </p>
          </div>
        </div>
      </div>
    </Modal>
  );
};

const SummaryLine: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="flex items-center justify-between text-slate-600 dark:text-zinc-400">
    <span>{label}</span>
    <span className="font-medium text-slate-900 tabular-nums dark:text-zinc-200">{value}</span>
  </div>
);
