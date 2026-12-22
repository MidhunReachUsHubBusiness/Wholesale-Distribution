import { z } from 'zod';
import { gstinRegex } from '@/utils/validators';

const positiveDecimalRegex = /^(?:\d+|\d*\.\d{1,2})$/;

export const ledgerAccountSchema = z.object({
  code: z
    .string()
    .trim()
    .min(3, 'Account code must be at least 3 characters')
    .max(16, 'Account code cannot exceed 16 characters')
    .regex(/^[A-Za-z0-9-]+$/, 'Use letters, numbers, or hyphens only'),
  name: z.string().trim().min(2, 'Account name is required').max(120),
  description: z.string().trim().max(240).optional(),
  accountType: z.enum(['asset', 'liability', 'equity', 'revenue', 'expense']),
  subType: z.enum([
    'cash_and_bank',
    'accounts_receivable',
    'inventory_asset',
    'input_tax_credit',
    'other_current_asset',
    'fixed_asset',
    'accounts_payable',
    'grn_clearing',
    'output_tax_payable',
    'other_current_liability',
    'owner_equity',
    'retained_earnings',
    'opening_balance_equity',
    'sales_revenue',
    'sales_returns_contra',
    'other_income',
    'cogs',
    'inventory_adjustment',
    'operating_expense',
    'rounding_adjustment',
  ]),
  parentAccountId: z.string().optional().nullable(),
  allowDirectPosting: z.boolean(),
});

export type LedgerAccountFormValues = z.infer<typeof ledgerAccountSchema>;

export const journalLineInputSchema = z
  .object({
    accountId: z.string().min(1, 'Select a GL account'),
    debitAmount: z
      .string()
      .trim()
      .regex(positiveDecimalRegex, 'Enter up to 2 decimal places'),
    creditAmount: z
      .string()
      .trim()
      .regex(positiveDecimalRegex, 'Enter up to 2 decimal places'),
    description: z.string().trim().max(180).optional(),
    partyType: z.enum(['customer', 'supplier']).optional(),
    partyId: z.string().optional(),
  })
  .refine(
    (line) => {
      const dr = Number(line.debitAmount);
      const cr = Number(line.creditAmount);
      return (dr > 0 && cr === 0) || (cr > 0 && dr === 0);
    },
    { message: 'Each line must have either a positive debit or a positive credit, not both' },
  );

export const manualJournalSchema = z.object({
  entryDate: z.string().min(1, 'Entry date is required'),
  reference: z.string().trim().max(64).optional(),
  memo: z.string().trim().min(3, 'Enter a concise journal narration').max(240),
  lines: z.array(journalLineInputSchema).min(2, 'At least two balanced lines are required'),
});

export type ManualJournalFormValues = z.infer<typeof manualJournalSchema>;

export const cashBankAccountSchema = z.object({
  accountName: z.string().trim().min(2, 'Account label is required').max(100),
  accountKind: z.enum(['cash', 'bank']),
  bankName: z.string().trim().max(80).optional(),
  accountNumberMasked: z.string().trim().max(32).optional(),
  ifscCode: z.string().trim().max(16).optional(),
  glAccountId: z.string().min(1, 'Linked GL asset account is required'),
  isDefault: z.boolean().optional(),
});

export type CashBankAccountFormValues = z.infer<typeof cashBankAccountSchema>;

export const expenseVoucherSchema = z.object({
  expenseDate: z.string().min(1, 'Expense date is required'),
  categoryAccountId: z.string().min(1, 'Select an expense GL account'),
  vendorName: z.string().trim().min(2, 'Vendor / payee name is required').max(120),
  vendorGstin: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || gstinRegex.test(v.toUpperCase()), 'Invalid 15-character GSTIN format'),
  description: z.string().trim().min(3, 'Expense description is required').max(240),
  supplyType: z.enum(['intra_state', 'inter_state']),
  taxableAmount: z
    .string()
    .trim()
    .regex(positiveDecimalRegex, 'Valid amount with max 2 decimals required')
    .refine((v) => Number(v) > 0, 'Amount must be greater than zero'),
  gstRate: z.coerce.number().min(0).max(28),
  taxEligibleForItc: z.boolean(),
  settlementMode: z.enum(['paid_immediately', 'accounts_payable']),
  paymentAccountId: z.string().optional(),
  supplierId: z.string().optional(),
});

export type ExpenseVoucherFormValues = z.infer<typeof expenseVoucherSchema>;

export const bankStatementLineSchema = z.object({
  bankAccountId: z.string().min(1, 'Select a cash or bank account'),
  statementDate: z.string().min(1, 'Statement date is required'),
  description: z.string().trim().min(2, 'Description is required').max(160),
  reference: z.string().trim().min(1, 'Bank reference is required').max(64),
  direction: z.enum(['deposit', 'withdrawal']),
  amount: z
    .string()
    .trim()
    .regex(positiveDecimalRegex, 'Enter amount with up to 2 decimals')
    .refine((v) => Number(v) > 0, 'Amount must be positive'),
});

export type BankStatementLineFormValues = z.infer<typeof bankStatementLineSchema>;
