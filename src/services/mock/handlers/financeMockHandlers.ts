import type {
  BankStatementLine,
  CashBankAccount,
  CreateCashBankAccountPayload,
  CreateExpenseVoucherPayload,
  CreateLedgerAccountPayload,
  CreateManualJournalPayload,
  CreateStatementLinePayload,
  ExpenseVoucher,
  LedgerAccount,
  ReverseJournalPayload,
  UpdateLedgerAccountPayload,
} from '@/features/finance/types/accounting';
import { hasAnyPermission, type PermissionCode } from '@/lib/permissions';
import { minorToDecimalString, toMinorUnits } from '@/utils/money';
import { getMockDb } from '../mockDb';
import type { Phase2HandlerContext } from '../phase2Handlers';
import {
  AccountingDomainError,
  buildCashBankAccountsView,
  buildCashFlowStatement,
  buildFinancialStatements,
  buildFinanceDashboardMetrics,
  buildGeneralLedger,
  buildGstTaxReport,
  buildLedgerAccountsWithBalances,
  buildSubledgerReport,
  buildTrialBalance,
  createManualJournal,
  postDraftJournal,
  postExpenseVoucherJournal,
  reversePostedJournal,
  syncPartySubledgerBalances,
} from '../phase4PostingEngine';
import { nextDocumentNumber } from '../referenceNumbers';

function paginateList<T>(items: T[], page = 1, pageSize = 15) {
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * pageSize;
  return {
    items: items.slice(start, start + pageSize),
    total,
    page: safePage,
    pageSize,
    totalPages,
  };
}

function handleDomainError(
  ctx: Phase2HandlerContext,
  err: unknown,
): never {
  if (err instanceof AccountingDomainError) {
    throw ctx.makeError(ctx.config, err.status, err.code, err.message, err.fieldErrors);
  }
  throw err;
}

function requireAnyPerm(
  ctx: Phase2HandlerContext,
  user: ReturnType<Phase2HandlerContext['requireAuthUser']>,
  tenantId: string,
  allowed: PermissionCode[],
) {
  const membership = ctx.requireTenantMembership(ctx.config, user, tenantId) as {
    permissions: PermissionCode[];
  };
  if (!hasAnyPermission(membership.permissions, allowed)) {
    throw ctx.makeError(
      ctx.config,
      403,
      'PERMISSION_DENIED',
      `Required permission missing (${allowed.join(' or ')}).`,
    );
  }
  return membership;
}

export function handleFinanceMockRoute(
  ctx: Phase2HandlerContext,
): { matched: true; data: unknown } | { matched: false } {
  const { config, path, method, query, params, parseBody, makeError, requireAuthUser, requireTenantMembership } = ctx;
  const db = getMockDb();

  // ======================== FINANCE DASHBOARD ========================
  const dashMatch = path.match(/^\/tenants\/([^/]+)\/finance\/dashboard\/$/);
  if (dashMatch && method === 'GET') {
    const tenantId = dashMatch[1]!;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId, 'finance.view');
    return { matched: true, data: buildFinanceDashboardMetrics(db, tenantId) };
  }

  // ======================== CHART OF ACCOUNTS ========================
  const accountsMatch = path.match(/^\/tenants\/([^/]+)\/finance\/accounts\/$/);
  if (accountsMatch) {
    const tenantId = accountsMatch[1]!;
    const user = requireAuthUser(config);

    if (method === 'GET') {
      requireAnyPerm(ctx, user, tenantId, [
        'finance.view',
        'finance.manage_accounts',
        'finance.view_journals',
        'finance.create_journal',
        'finance.view_expenses',
        'finance.manage_expenses',
      ]);
      let list = buildLedgerAccountsWithBalances(db, tenantId);
      const accountType = (params.type as string | undefined) ?? query.get('type') ?? 'all';
      const search = ((params.search as string | undefined) ?? query.get('search') ?? '').trim().toLowerCase();
      const activeOnly = ((params.activeOnly as string | undefined) ?? query.get('activeOnly')) === 'true';

      if (accountType && accountType !== 'all') {
        list = list.filter((a) => a.accountType === accountType);
      }
      if (activeOnly) list = list.filter((a) => a.isActive);
      if (search) {
        list = list.filter(
          (a) =>
            a.code.toLowerCase().includes(search) ||
            a.name.toLowerCase().includes(search) ||
            a.subType.toLowerCase().includes(search),
        );
      }
      return { matched: true, data: list };
    }

    if (method === 'POST') {
      requireTenantMembership(config, user, tenantId, 'finance.manage_accounts');
      const body = parseBody<CreateLedgerAccountPayload>(config.data);
      const codeUpper = body.code.trim().toUpperCase();
      if (db.ledgerAccounts.some((a) => a.tenantId === tenantId && a.code.toUpperCase() === codeUpper)) {
        throw makeError(
          config,
          409,
          'DUPLICATE_ACCOUNT_CODE',
          `Account code "${codeUpper}" already exists in Chart of Accounts.`,
          { code: 'Account code already in use' },
        );
      }

      const normalBalance =
        body.subType === 'sales_returns_contra' ||
        body.accountType === 'asset' ||
        body.accountType === 'expense'
          ? 'debit'
          : 'credit';

      const nowIso = new Date().toISOString();
      const created: LedgerAccount = {
        id: `coa-${tenantId}-${Date.now()}`,
        tenantId,
        code: codeUpper,
        name: body.name.trim(),
        description: body.description?.trim() || undefined,
        accountType: body.accountType,
        subType: body.subType,
        normalBalance,
        parentAccountId: body.parentAccountId ?? null,
        isSystemControl: false,
        allowDirectPosting: body.allowDirectPosting,
        isActive: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      db.ledgerAccounts.push(created);
      const view = buildLedgerAccountsWithBalances(db, tenantId).find((a) => a.id === created.id)!;
      return { matched: true, data: view };
    }
  }

  const accountDetailMatch = path.match(/^\/tenants\/([^/]+)\/finance\/accounts\/([^/]+)\/$/);
  if (accountDetailMatch && method === 'PATCH') {
    const [, tenantId, accountId] = accountDetailMatch;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId!, 'finance.manage_accounts');

    const account = db.ledgerAccounts.find((a) => a.id === accountId && a.tenantId === tenantId);
    if (!account) throw makeError(config, 404, 'ACCOUNT_NOT_FOUND', 'Ledger account not found.');

    const body = parseBody<UpdateLedgerAccountPayload>(config.data);
    if (body.isActive === false) {
      if (account.isSystemControl) {
        throw makeError(
          config,
          409,
          'SYSTEM_ACCOUNT_LOCKED',
          'System control accounts cannot be deactivated.',
        );
      }
      const view = buildLedgerAccountsWithBalances(db, tenantId!).find((a) => a.id === account.id);
      if (view && view.netBalanceMinor !== 0) {
        throw makeError(
          config,
          409,
          'NON_ZERO_ACCOUNT_BALANCE',
          `Cannot deactivate "${account.code} ${account.name}" with non-zero balance (${view.netBalance}).`,
        );
      }
    }

    if (account.isSystemControl && body.allowDirectPosting === true) {
      throw makeError(
        config,
        400,
        'CONTROL_ACCOUNT_POLICY',
        'System control accounts only accept automated subledger entries.',
      );
    }

    if (body.name !== undefined) account.name = body.name.trim();
    if (body.description !== undefined) account.description = body.description.trim() || undefined;
    if (body.isActive !== undefined) account.isActive = body.isActive;
    if (body.allowDirectPosting !== undefined) account.allowDirectPosting = body.allowDirectPosting;
    account.updatedAt = new Date().toISOString();

    const updatedView = buildLedgerAccountsWithBalances(db, tenantId!).find((a) => a.id === account.id)!;
    return { matched: true, data: updatedView };
  }

  // ======================== FISCAL PERIODS ========================
  const periodsMatch = path.match(/^\/tenants\/([^/]+)\/finance\/periods\/$/);
  if (periodsMatch && method === 'GET') {
    const tenantId = periodsMatch[1]!;
    const user = requireAuthUser(config);
    requireAnyPerm(ctx, user, tenantId, ['finance.view_periods', 'finance.view', 'finance.view_journals']);
    const list = db.fiscalPeriods
      .filter((p) => p.tenantId === tenantId)
      .sort((a, b) => a.startDate.localeCompare(b.startDate));
    return { matched: true, data: list };
  }

  const periodActionMatch = path.match(/^\/tenants\/([^/]+)\/finance\/periods\/([^/]+)\/([^/]+)\/$/);
  if (periodActionMatch && method === 'POST') {
    const [, tenantId, periodId, action] = periodActionMatch;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId!, 'finance.manage_periods');

    const period = db.fiscalPeriods.find((p) => p.id === periodId && p.tenantId === tenantId);
    if (!period) throw makeError(config, 404, 'PERIOD_NOT_FOUND', 'Fiscal period not found.');
    const body = parseBody<{ notes?: string }>(config.data ?? {});
    const nowIso = new Date().toISOString();

    if (action === 'soft-close') {
      if (period.status === 'closed') {
        throw makeError(config, 409, 'PERIOD_ALREADY_CLOSED', 'Reopen a closed period before soft-closing.');
      }
      period.status = 'soft_closed';
      period.closedByName = user.fullName;
      period.closedAt = nowIso;
      if (body.notes) period.notes = body.notes.trim();
      return { matched: true, data: period };
    }

    if (action === 'close') {
      period.status = 'closed';
      period.closedByName = user.fullName;
      period.closedAt = nowIso;
      if (body.notes) period.notes = body.notes.trim();
      return { matched: true, data: period };
    }

    if (action === 'reopen' || action === 'open') {
      period.status = 'open';
      period.reopenedByName = user.fullName;
      period.reopenedAt = nowIso;
      if (body.notes) period.notes = body.notes.trim();
      return { matched: true, data: period };
    }
  }

  // ======================== JOURNAL ENTRIES ========================
  const journalsMatch = path.match(/^\/tenants\/([^/]+)\/finance\/journals\/$/);
  if (journalsMatch) {
    const tenantId = journalsMatch[1]!;
    const user = requireAuthUser(config);

    if (method === 'GET') {
      requireAnyPerm(ctx, user, tenantId, ['finance.view_journals', 'finance.view', 'finance.view_reports']);
      let list = db.journalEntries.filter((j) => j.tenantId === tenantId);
      const search = ((params.search as string | undefined) ?? query.get('search') ?? '').trim().toLowerCase();
      const status = (params.status as string | undefined) ?? query.get('status') ?? 'all';
      const sourceEventType = (params.sourceEventType as string | undefined) ?? query.get('sourceEventType') ?? 'all';
      const periodId = (params.periodId as string | undefined) ?? query.get('periodId') ?? 'all';
      const dateFrom = (params.dateFrom as string | undefined) ?? query.get('dateFrom') ?? '';
      const dateTo = (params.dateTo as string | undefined) ?? query.get('dateTo') ?? '';

      if (search) {
        list = list.filter(
          (j) =>
            j.journalNumber.toLowerCase().includes(search) ||
            j.memo.toLowerCase().includes(search) ||
            (j.sourceDocumentNumber ?? '').toLowerCase().includes(search) ||
            (j.reference ?? '').toLowerCase().includes(search) ||
            j.lines.some((l) => l.accountName.toLowerCase().includes(search) || l.accountCode.toLowerCase().includes(search)),
        );
      }
      if (status && status !== 'all') list = list.filter((j) => j.status === status);
      if (sourceEventType && sourceEventType !== 'all') {
        list = list.filter((j) => j.sourceEventType === sourceEventType);
      }
      if (periodId && periodId !== 'all') list = list.filter((j) => j.periodId === periodId);
      if (dateFrom) list = list.filter((j) => j.entryDate >= dateFrom);
      if (dateTo) list = list.filter((j) => j.entryDate <= dateTo);

      list = [...list].sort(
        (a, b) => b.entryDate.localeCompare(a.entryDate) || b.createdAt.localeCompare(a.createdAt),
      );
      const page = Number(params.page ?? query.get('page') ?? 1);
      const pageSize = Number(params.pageSize ?? query.get('pageSize') ?? 12);
      return { matched: true, data: paginateList(list, page, pageSize) };
    }

    if (method === 'POST') {
      requireTenantMembership(config, user, tenantId, 'finance.create_journal');
      const body = parseBody<CreateManualJournalPayload>(config.data);
      if (body.postImmediately) {
        requireTenantMembership(config, user, tenantId, 'finance.post_journal');
      }
      if (body.allowSoftClosedOverride) {
        requireTenantMembership(config, user, tenantId, 'finance.manage_periods');
      }
      try {
        const created = createManualJournal(db, tenantId, user.fullName, body);
        return { matched: true, data: created };
      } catch (err) {
        handleDomainError(ctx, err);
      }
    }
  }

  const journalDetailMatch = path.match(/^\/tenants\/([^/]+)\/finance\/journals\/([^/]+)\/$/);
  if (journalDetailMatch) {
    const [, tenantId, journalId] = journalDetailMatch;
    const user = requireAuthUser(config);
    const journal = db.journalEntries.find((j) => j.id === journalId && j.tenantId === tenantId);
    if (!journal) throw makeError(config, 404, 'JOURNAL_NOT_FOUND', 'Journal entry not found.');

    if (method === 'GET') {
      requireAnyPerm(ctx, user, tenantId!, ['finance.view_journals', 'finance.view', 'finance.view_reports']);
      return { matched: true, data: journal };
    }
  }

  const journalActionMatch = path.match(/^\/tenants\/([^/]+)\/finance\/journals\/([^/]+)\/([^/]+)\/$/);
  if (journalActionMatch && method === 'POST') {
    const [, tenantId, journalId, action] = journalActionMatch;
    const user = requireAuthUser(config);

    if (action === 'post') {
      requireTenantMembership(config, user, tenantId!, 'finance.post_journal');
      const body = parseBody<{ allowSoftClosedOverride?: boolean }>(config.data ?? {});
      if (body.allowSoftClosedOverride) {
        requireTenantMembership(config, user, tenantId!, 'finance.manage_periods');
      }
      try {
        const posted = postDraftJournal(db, tenantId!, journalId!, user.fullName, Boolean(body.allowSoftClosedOverride));
        return { matched: true, data: posted };
      } catch (err) {
        handleDomainError(ctx, err);
      }
    }

    if (action === 'reverse') {
      requireTenantMembership(config, user, tenantId!, 'finance.reverse_journal');
      const body = parseBody<ReverseJournalPayload>(config.data);
      if (body.allowSoftClosedOverride) {
        requireTenantMembership(config, user, tenantId!, 'finance.manage_periods');
      }
      try {
        const res = reversePostedJournal(
          db,
          tenantId!,
          journalId!,
          user.fullName,
          body.reversalDate,
          body.reason,
          Boolean(body.allowSoftClosedOverride),
        );
        return { matched: true, data: res };
      } catch (err) {
        handleDomainError(ctx, err);
      }
    }

    if (action === 'discard') {
      requireTenantMembership(config, user, tenantId!, 'finance.create_journal');
      const idx = db.journalEntries.findIndex((j) => j.id === journalId && j.tenantId === tenantId);
      if (idx < 0) throw makeError(config, 404, 'JOURNAL_NOT_FOUND', 'Journal entry not found.');
      if (db.journalEntries[idx]!.status !== 'draft') {
        throw makeError(
          config,
          409,
          'JOURNAL_IMMUTABLE',
          'Posted or reversed journal entries are immutable and cannot be deleted; create a reversal instead.',
        );
      }
      db.journalEntries.splice(idx, 1);
      return { matched: true, data: { discardedId: journalId } };
    }
  }

  // ======================== REPORTS (GL, TB, P&L / BS) ========================
  const glMatch = path.match(/^\/tenants\/([^/]+)\/finance\/reports\/general-ledger\/$/);
  if (glMatch && method === 'GET') {
    const tenantId = glMatch[1]!;
    const user = requireAuthUser(config);
    requireAnyPerm(ctx, user, tenantId, ['finance.view_journals', 'finance.view_reports', 'finance.view']);
    const accountId = (params.accountId as string | undefined) ?? query.get('accountId') ?? undefined;
    const dateFrom = (params.dateFrom as string | undefined) ?? query.get('dateFrom') ?? undefined;
    const dateTo = (params.dateTo as string | undefined) ?? query.get('dateTo') ?? undefined;
    const search = (params.search as string | undefined) ?? query.get('search') ?? undefined;
    try {
      return { matched: true, data: buildGeneralLedger(db, tenantId, { accountId: accountId === 'all' ? undefined : accountId, dateFrom, dateTo, search }) };
    } catch (err) {
      handleDomainError(ctx, err);
    }
  }

  const tbMatch = path.match(/^\/tenants\/([^/]+)\/finance\/reports\/trial-balance\/$/);
  if (tbMatch && method === 'GET') {
    const tenantId = tbMatch[1]!;
    const user = requireAuthUser(config);
    requireAnyPerm(ctx, user, tenantId, ['finance.view_reports', 'finance.view']);
    const asOfDate = (params.asOfDate as string | undefined) ?? query.get('asOfDate') ?? '2027-03-31';
    const periodId = (params.periodId as string | undefined) ?? query.get('periodId') ?? undefined;
    return {
      matched: true,
      data: buildTrialBalance(db, tenantId, { asOfDate, periodId: periodId === 'all' ? undefined : periodId }),
    };
  }

  const stmtMatch = path.match(/^\/tenants\/([^/]+)\/finance\/reports\/statements\/$/);
  if (stmtMatch && method === 'GET') {
    const tenantId = stmtMatch[1]!;
    const user = requireAuthUser(config);
    requireAnyPerm(ctx, user, tenantId, ['finance.view_reports', 'finance.view']);
    const dateFrom = (params.dateFrom as string | undefined) ?? query.get('dateFrom') ?? '2026-04-01';
    const dateTo = (params.dateTo as string | undefined) ?? query.get('dateTo') ?? '2026-12-31';
    return { matched: true, data: buildFinancialStatements(db, tenantId, dateFrom, dateTo) };
  }

  const cfMatch = path.match(/^\/tenants\/([^/]+)\/finance\/reports\/cash-flow\/$/);
  if (cfMatch && method === 'GET') {
    const tenantId = cfMatch[1]!;
    const user = requireAuthUser(config);
    requireAnyPerm(ctx, user, tenantId, ['finance.view_reports', 'finance.view']);
    const dateFrom = (params.dateFrom as string | undefined) ?? query.get('dateFrom') ?? '2026-04-01';
    const dateTo = (params.dateTo as string | undefined) ?? query.get('dateTo') ?? '2026-12-31';
    return { matched: true, data: buildCashFlowStatement(db, tenantId, dateFrom, dateTo) };
  }

  // ======================== AR / AP SUBLEDGERS ========================
  const subledgersMatch = path.match(/^\/tenants\/([^/]+)\/finance\/subledgers\/$/);
  if (subledgersMatch && method === 'GET') {
    const tenantId = subledgersMatch[1]!;
    const user = requireAuthUser(config);
    requireAnyPerm(ctx, user, tenantId, ['finance.view_subledgers', 'finance.view', 'finance.view_reports']);
    const type = ((params.type as string | undefined) ?? query.get('type') ?? 'receivable') as 'receivable' | 'payable';
    const asOfDate = (params.asOfDate as string | undefined) ?? query.get('asOfDate') ?? '2026-12-22';
    return { matched: true, data: buildSubledgerReport(db, tenantId, type, asOfDate) };
  }

  // ======================== CASH & BANK + RECONCILIATION ========================
  const bankAccMatch = path.match(/^\/tenants\/([^/]+)\/finance\/bank-accounts\/$/);
  if (bankAccMatch) {
    const tenantId = bankAccMatch[1]!;
    const user = requireAuthUser(config);

    if (method === 'GET') {
      requireAnyPerm(ctx, user, tenantId, [
        'finance.view',
        'finance.manage_bank_accounts',
        'finance.reconcile',
        'finance.view_expenses',
        'finance.manage_expenses',
        'sales.record_payments',
        'purchases.record_payments',
      ]);
      return { matched: true, data: buildCashBankAccountsView(db, tenantId) };
    }

    if (method === 'POST') {
      requireTenantMembership(config, user, tenantId, 'finance.manage_bank_accounts');
      const body = parseBody<CreateCashBankAccountPayload>(config.data);
      const glAcc = db.ledgerAccounts.find(
        (a) => a.id === body.glAccountId && a.tenantId === tenantId && a.subType === 'cash_and_bank',
      );
      if (!glAcc) {
        throw makeError(
          config,
          400,
          'INVALID_BANK_GL_ACCOUNT',
          'Cash/bank account must link to an active Cash & Bank GL asset account.',
        );
      }

      if (body.isDefault) {
        for (const existing of db.cashBankAccounts) {
          if (existing.tenantId === tenantId && existing.accountKind === body.accountKind) {
            existing.isDefault = false;
          }
        }
      }

      const created: CashBankAccount = {
        id: `cb-${tenantId}-${Date.now()}`,
        tenantId,
        accountName: body.accountName.trim(),
        accountKind: body.accountKind,
        bankName: body.bankName?.trim() || undefined,
        accountNumberMasked: body.accountNumberMasked?.trim() || undefined,
        ifscCode: body.ifscCode?.trim().toUpperCase() || undefined,
        glAccountId: glAcc.id,
        glAccountCode: glAcc.code,
        glAccountName: glAcc.name,
        isDefault: Boolean(body.isDefault),
        status: 'active',
        bookBalanceMinor: 0,
        bookBalance: '0.00',
        unreconciledStatementCount: 0,
        createdAt: new Date().toISOString(),
      };
      db.cashBankAccounts.push(created);
      return {
        matched: true,
        data: buildCashBankAccountsView(db, tenantId).find((b) => b.id === created.id)!,
      };
    }
  }

  const bankDetailMatch = path.match(/^\/tenants\/([^/]+)\/finance\/bank-accounts\/([^/]+)\/$/);
  if (bankDetailMatch && method === 'PATCH') {
    const [, tenantId, accountId] = bankDetailMatch;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId!, 'finance.manage_bank_accounts');
    const acc = db.cashBankAccounts.find((b) => b.id === accountId && b.tenantId === tenantId);
    if (!acc) throw makeError(config, 404, 'BANK_ACCOUNT_NOT_FOUND', 'Cash/bank account not found.');
    const body = parseBody<Partial<CashBankAccount>>(config.data);
    if (body.isDefault) {
      for (const item of db.cashBankAccounts) {
        if (item.tenantId === tenantId && item.accountKind === acc.accountKind) {
          item.isDefault = item.id === acc.id;
        }
      }
    }
    if (body.status) acc.status = body.status;
    if (body.accountName) acc.accountName = body.accountName.trim();
    return {
      matched: true,
      data: buildCashBankAccountsView(db, tenantId!).find((b) => b.id === acc.id)!,
    };
  }

  const reconLinesMatch = path.match(/^\/tenants\/([^/]+)\/finance\/reconciliation\/lines\/$/);
  if (reconLinesMatch) {
    const tenantId = reconLinesMatch[1]!;
    const user = requireAuthUser(config);

    if (method === 'GET') {
      requireAnyPerm(ctx, user, tenantId, ['finance.reconcile', 'finance.view_subledgers', 'finance.view']);
      const bankAccountId = (params.bankAccountId as string | undefined) ?? query.get('bankAccountId') ?? 'all';
      let lines = db.bankStatementLines.filter((l) => l.tenantId === tenantId);
      if (bankAccountId && bankAccountId !== 'all') {
        lines = lines.filter((l) => l.bankAccountId === bankAccountId);
      }
      lines = [...lines].sort((a, b) => b.statementDate.localeCompare(a.statementDate));

      const matchedJournalIds = new Set(
        db.bankStatementLines
          .filter((l) => l.tenantId === tenantId && l.status === 'matched' && l.matchedJournalId)
          .map((l) => l.matchedJournalId!),
      );
      const bankGlIds = new Set(
        db.cashBankAccounts
          .filter((b) => b.tenantId === tenantId && (bankAccountId === 'all' || b.id === bankAccountId))
          .map((b) => b.glAccountId),
      );
      const candidateJournals = db.journalEntries
        .filter(
          (j) =>
            j.tenantId === tenantId &&
            j.status === 'posted' &&
            !matchedJournalIds.has(j.id) &&
            j.lines.some((l) => bankGlIds.has(l.accountId)),
        )
        .sort((a, b) => b.entryDate.localeCompare(a.entryDate));

      return { matched: true, data: { lines, candidateJournals } };
    }

    if (method === 'POST') {
      requireTenantMembership(config, user, tenantId, 'finance.reconcile');
      const body = parseBody<CreateStatementLinePayload>(config.data);
      const bank = db.cashBankAccounts.find(
        (b) => b.id === body.bankAccountId && b.tenantId === tenantId,
      );
      if (!bank) throw makeError(config, 404, 'BANK_ACCOUNT_NOT_FOUND', 'Cash/bank account not found.');
      const amountMinor = toMinorUnits(body.amount);
      if (amountMinor <= 0) throw makeError(config, 400, 'INVALID_AMOUNT', 'Amount must exceed zero.');

      const created: BankStatementLine = {
        id: `bsl-${Date.now()}`,
        tenantId,
        bankAccountId: bank.id,
        statementDate: body.statementDate,
        description: body.description.trim(),
        reference: body.reference.trim(),
        direction: body.direction,
        amountMinor,
        amount: minorToDecimalString(amountMinor),
        status: 'unmatched',
        createdAt: new Date().toISOString(),
      };
      db.bankStatementLines.unshift(created);
      return { matched: true, data: created };
    }
  }

  const reconActionMatch = path.match(/^\/tenants\/([^/]+)\/finance\/reconciliation\/lines\/([^/]+)\/([^/]+)\/$/);
  if (reconActionMatch && method === 'POST') {
    const [, tenantId, lineId, action] = reconActionMatch;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId!, 'finance.reconcile');
    const line = db.bankStatementLines.find((l) => l.id === lineId && l.tenantId === tenantId);
    if (!line) throw makeError(config, 404, 'STATEMENT_LINE_NOT_FOUND', 'Statement line not found.');

    if (action === 'match') {
      if (line.status !== 'unmatched') {
        throw makeError(
          config,
          409,
          'STATEMENT_LINE_ALREADY_RECONCILED',
          `Statement line is already ${line.status}; unmatch it before linking another journal.`,
        );
      }

      const body = parseBody<{ journalId: string }>(config.data);
      const journal = db.journalEntries.find(
        (j) => j.id === body.journalId && j.tenantId === tenantId && j.status === 'posted',
      );
      if (!journal) throw makeError(config, 404, 'JOURNAL_NOT_FOUND', 'Select a posted journal entry.');

      const existingMatch = db.bankStatementLines.find(
        (l) =>
          l.tenantId === tenantId &&
          l.id !== line.id &&
          l.status === 'matched' &&
          l.matchedJournalId === journal.id,
      );
      if (existingMatch) {
        throw makeError(
          config,
          409,
          'JOURNAL_ALREADY_MATCHED',
          `Journal ${journal.journalNumber} is already matched to statement line "${existingMatch.reference || existingMatch.description}".`,
        );
      }

      const bank = db.cashBankAccounts.find((b) => b.id === line.bankAccountId);
      const matchingGlLines = journal.lines.filter((l) => l.accountId === bank?.glAccountId);
      if (matchingGlLines.length === 0) {
        throw makeError(
          config,
          400,
          'GL_ACCOUNT_MISMATCH',
          'Selected journal entry does not touch this cash/bank GL account.',
        );
      }

      const glExpectedMinor = matchingGlLines.reduce(
        (sum, l) => sum + (line.direction === 'deposit' ? l.debitMinor : l.creditMinor),
        0,
      );
      if (glExpectedMinor !== line.amountMinor) {
        throw makeError(
          config,
          422,
          'RECONCILIATION_AMOUNT_MISMATCH',
          `Statement line (${line.amount}) does not match ledger ${line.direction} (${minorToDecimalString(glExpectedMinor)}).`,
        );
      }

      line.status = 'matched';
      line.matchedJournalId = journal.id;
      line.matchedJournalNumber = journal.journalNumber;
      line.matchedAt = new Date().toISOString();
      return { matched: true, data: line };
    }

    if (action === 'unmatch') {
      line.status = 'unmatched';
      line.matchedJournalId = undefined;
      line.matchedJournalNumber = undefined;
      line.matchedAt = undefined;
      return { matched: true, data: line };
    }

    if (action === 'exclude') {
      if (line.status === 'matched') {
        throw makeError(
          config,
          409,
          'STATEMENT_LINE_ALREADY_RECONCILED',
          'Unmatch the statement line before excluding it.',
        );
      }
      line.status = 'excluded';
      return { matched: true, data: line };
    }
  }

  // ======================== EXPENSES ========================
  const expensesMatch = path.match(/^\/tenants\/([^/]+)\/finance\/expenses\/$/);
  if (expensesMatch) {
    const tenantId = expensesMatch[1]!;
    const user = requireAuthUser(config);

    if (method === 'GET') {
      requireAnyPerm(ctx, user, tenantId, ['finance.view_expenses', 'finance.view']);
      let list = db.expenseVouchers.filter((e) => e.tenantId === tenantId);
      const status = (params.status as string | undefined) ?? query.get('status') ?? 'all';
      const search = ((params.search as string | undefined) ?? query.get('search') ?? '').trim().toLowerCase();
      if (status && status !== 'all') list = list.filter((e) => e.status === status);
      if (search) {
        list = list.filter(
          (e) =>
            e.voucherNumber.toLowerCase().includes(search) ||
            e.vendorName.toLowerCase().includes(search) ||
            e.description.toLowerCase().includes(search),
        );
      }
      return {
        matched: true,
        data: [...list].sort((a, b) => b.expenseDate.localeCompare(a.expenseDate) || b.createdAt.localeCompare(a.createdAt)),
      };
    }

    if (method === 'POST') {
      requireTenantMembership(config, user, tenantId, 'finance.manage_expenses');
      const body = parseBody<CreateExpenseVoucherPayload>(config.data);
      if (body.idempotencyKey) {
        const cached = db.processedIdempotencyKeys[`${tenantId}:expense:${body.idempotencyKey}`];
        if (cached) return { matched: true, data: cached };
      }
      if (body.postImmediately) {
        requireTenantMembership(config, user, tenantId, 'finance.approve_expenses');
      }

      const tenant = db.tenants.find((t) => t.id === tenantId);
      const taxRegime = tenant?.registration.taxRegistrationType ?? 'Regular GST';
      const gstRate = Number(body.gstRate || 0);
      if (gstRate > 0 && (taxRegime === 'VAT / International' || taxRegime === 'Unregistered')) {
        throw makeError(
          config,
          400,
          'UNSUPPORTED_TAX_REGIME',
          `Tenant registration "${taxRegime}" cannot record Indian GST (${gstRate}%) on expenses; set GST rate to 0%.`,
        );
      }

      if (body.supplierId) {
        const validSup = db.suppliers.find((s) => s.id === body.supplierId && s.tenantId === tenantId);
        if (!validSup) {
          throw makeError(
            config,
            404,
            'SUPPLIER_NOT_FOUND',
            'Selected supplier does not belong to the active business.',
          );
        }
      }

      const category = db.ledgerAccounts.find(
        (a) =>
          a.id === body.categoryAccountId &&
          a.tenantId === tenantId &&
          a.accountType === 'expense' &&
          a.allowDirectPosting,
      );
      if (!category) {
        throw makeError(config, 400, 'INVALID_EXPENSE_CATEGORY', 'Select an active direct-posting expense account.');
      }

      const taxableMinor = toMinorUnits(body.taxableAmount);
      if (taxableMinor <= 0) {
        throw makeError(config, 400, 'INVALID_EXPENSE_AMOUNT', 'Taxable amount must be greater than zero.');
      }
      const totalTaxMinor = Math.round((taxableMinor * gstRate) / 100);
      const cgstMinor = body.supplyType === 'intra_state' ? Math.round(totalTaxMinor / 2) : 0;
      const sgstMinor = body.supplyType === 'intra_state' ? totalTaxMinor - cgstMinor : 0;
      const igstMinor = body.supplyType === 'inter_state' ? totalTaxMinor : 0;
      const totalMinor = taxableMinor + totalTaxMinor;

      const payBank =
        body.settlementMode === 'paid_immediately'
          ? body.paymentAccountId
            ? db.cashBankAccounts.find(
                (b) => b.id === body.paymentAccountId && b.tenantId === tenantId && b.status === 'active',
              )
            : db.cashBankAccounts.find((b) => b.tenantId === tenantId && b.status === 'active')
          : undefined;
      if (body.settlementMode === 'paid_immediately' && !payBank) {
        throw makeError(
          config,
          400,
          'PAYMENT_ACCOUNT_REQUIRED',
          'Select an active Cash or Bank account belonging to this business.',
        );
      }

      const nowIso = new Date().toISOString();
      const created: ExpenseVoucher = {
        id: `exp-${Date.now()}`,
        tenantId,
        voucherNumber: nextDocumentNumber(db.docSequences, tenantId, 'EXP'),
        expenseDate: body.expenseDate,
        categoryAccountId: category.id,
        categoryAccountCode: category.code,
        categoryAccountName: category.name,
        vendorName: body.vendorName.trim(),
        vendorGstin: body.vendorGstin?.trim().toUpperCase() || undefined,
        supplierId: body.supplierId || undefined,
        description: body.description.trim(),
        supplyType: body.supplyType,
        gstRate,
        taxEligibleForItc: taxRegime === 'Regular GST' ? Boolean(body.taxEligibleForItc) : false,
        taxableMinor,
        cgstMinor,
        sgstMinor,
        igstMinor,
        totalMinor,
        taxableAmount: minorToDecimalString(taxableMinor),
        cgstAmount: minorToDecimalString(cgstMinor),
        sgstAmount: minorToDecimalString(sgstMinor),
        igstAmount: minorToDecimalString(igstMinor),
        totalAmount: minorToDecimalString(totalMinor),
        settlementMode: body.settlementMode,
        paymentAccountId: payBank?.id,
        paymentAccountName: payBank?.accountName,
        status: body.postImmediately ? 'approved' : 'draft',
        createdByName: user.fullName,
        approvedByName: body.postImmediately ? user.fullName : undefined,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      try {
        if (body.postImmediately) {
          postExpenseVoucherJournal(db, tenantId, created, user.fullName);
          syncPartySubledgerBalances(db, tenantId);
        }
        db.expenseVouchers.unshift(created);
        if (body.idempotencyKey) {
          db.processedIdempotencyKeys[`${tenantId}:expense:${body.idempotencyKey}`] = created;
        }
        return { matched: true, data: created };
      } catch (err) {
        handleDomainError(ctx, err);
      }
    }
  }

  const expenseActionMatch = path.match(/^\/tenants\/([^/]+)\/finance\/expenses\/([^/]+)\/([^/]+)\/$/);
  if (expenseActionMatch && method === 'POST') {
    const [, tenantId, expId, action] = expenseActionMatch;
    const user = requireAuthUser(config);
    const voucher = db.expenseVouchers.find((e) => e.id === expId && e.tenantId === tenantId);
    if (!voucher) throw makeError(config, 404, 'EXPENSE_NOT_FOUND', 'Expense voucher not found.');
    const nowIso = new Date().toISOString();

    if (action === 'approve') {
      requireTenantMembership(config, user, tenantId!, 'finance.approve_expenses');
      if (voucher.status !== 'draft') {
        throw makeError(config, 400, 'INVALID_TRANSITION', 'Only draft expenses can be approved.');
      }
      voucher.status = 'approved';
      voucher.approvedByName = user.fullName;
      voucher.updatedAt = nowIso;
      return { matched: true, data: voucher };
    }

    if (action === 'post') {
      requireTenantMembership(config, user, tenantId!, 'finance.manage_expenses');
      if (!['draft', 'approved'].includes(voucher.status)) {
        throw makeError(config, 409, 'EXPENSE_ALREADY_POSTED_OR_CANCELLED', `Cannot post expense in status "${voucher.status}".`);
      }
      if (voucher.status === 'draft') {
        requireTenantMembership(config, user, tenantId!, 'finance.approve_expenses');
        voucher.approvedByName = user.fullName;
      }
      try {
        postExpenseVoucherJournal(db, tenantId!, voucher, user.fullName);
        syncPartySubledgerBalances(db, tenantId!);
        return { matched: true, data: voucher };
      } catch (err) {
        handleDomainError(ctx, err);
      }
    }

    if (action === 'cancel') {
      requireTenantMembership(config, user, tenantId!, 'finance.manage_expenses');
      if (voucher.status === 'posted') {
        throw makeError(config, 409, 'EXPENSE_POSTED_IMMUTABLE', 'Posted expense vouchers cannot be cancelled; reverse the GL journal instead.');
      }
      voucher.status = 'cancelled';
      voucher.updatedAt = nowIso;
      return { matched: true, data: voucher };
    }
  }

  // ======================== TAX / GST REPORT ========================
  const gstReportMatch = path.match(/^\/tenants\/([^/]+)\/finance\/tax\/gst-summary\/$/);
  if (gstReportMatch && method === 'GET') {
    const tenantId = gstReportMatch[1]!;
    const user = requireAuthUser(config);
    requireAnyPerm(ctx, user, tenantId, ['finance.view_tax_reports', 'finance.view_reports', 'finance.view']);
    const dateFrom = (params.dateFrom as string | undefined) ?? query.get('dateFrom') ?? '2026-04-01';
    const dateTo = (params.dateTo as string | undefined) ?? query.get('dateTo') ?? '2026-12-31';
    return { matched: true, data: buildGstTaxReport(db, tenantId, dateFrom, dateTo) };
  }

  return { matched: false };
}
