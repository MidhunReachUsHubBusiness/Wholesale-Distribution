from datetime import date, timedelta
from decimal import Decimal

from django.db import transaction
from django.db.models import F, Q, Sum
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import serializers as drf_serializers
from rest_framework import status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.services import extract_idempotency_key, next_document_number
from apps.customers.models import Customer
from apps.inventory.services import to_minor
from apps.suppliers.models import Supplier
from shared.exceptions import AppBaseException
from shared.permissions import HasTenantPermission
from shared.utilities.pagination import StandardResultsSetPagination

from .models import (
    BankStatementLine,
    CashBankAccount,
    ExpenseVoucher,
    FiscalPeriod,
    JournalEntry,
    JournalLine,
    LedgerAccount,
)
from .posting import (
    assert_period_allows_posting,
    create_journal_entry,
    ensure_coa_and_periods_bootstrapped,
    minor_to_str,
    post_draft_journal,
    post_expense_voucher_journal,
    reverse_posted_journal,
)
from .reports import (
    POSTED_STATUSES,
    build_account_balance_views,
    build_finance_dashboard,
    build_financial_statements,
    build_general_ledger,
    build_gst_tax_report,
    build_subledger_summary,
    build_trial_balance,
)
from .serializers import (
    BankStatementLineSerializer,
    CreateCashBankAccountSerializer,
    CreateExpenseVoucherSerializer,
    CreateLedgerAccountSerializer,
    CreateManualJournalSerializer,
    CreateStatementLineSerializer,
    ExpenseVoucherSerializer,
    FiscalPeriodSerializer,
    JournalEntrySerializer,
    ReverseJournalSerializer,
    UpdateLedgerAccountSerializer,
)


def _parse_date(raw: str | None, fallback: date) -> date:
    if raw:
        try:
            return date.fromisoformat(str(raw).strip()[:10])
        except ValueError:
            pass
    return fallback


class FinanceDashboardView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('finance.view',)

    @extend_schema(tags=['Finance'], operation_id='tenants_finance_dashboard_retrieve', responses={200: OpenApiTypes.OBJECT})
    def get(self, request: Request, tenant_id: str) -> Response:
        data = build_finance_dashboard(request.tenant)
        recent = (
            JournalEntry.objects.filter(tenant=request.tenant)
            .select_related('period', 'reversed_journal')
            .prefetch_related('lines__account')[:6]
        )
        data['recent_journals'] = JournalEntrySerializer(recent, many=True).data
        return Response(data, status=status.HTTP_200_OK)


class LedgerAccountListCreateView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {'GET': ('finance.view',), 'POST': ('finance.manage_accounts',)}
    pagination_class = None

    @extend_schema(tags=['Finance'], operation_id='tenants_finance_accounts_list', responses={200: OpenApiTypes.OBJECT})
    def get(self, request: Request, tenant_id: str) -> Response:
        return Response(build_account_balance_views(request.tenant), status=status.HTTP_200_OK)

    @extend_schema(tags=['Finance'], operation_id='tenants_finance_accounts_create', request=CreateLedgerAccountSerializer, responses={201: OpenApiTypes.OBJECT})
    @transaction.atomic
    def post(self, request: Request, tenant_id: str) -> Response:
        ensure_coa_and_periods_bootstrapped(request.tenant)
        serializer = CreateLedgerAccountSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        code_clean = data['code'].strip().upper()
        if LedgerAccount.objects.filter(tenant=request.tenant, code=code_clean).exists():
            raise AppBaseException(f'Account code "{code_clean}" already exists.', code='DUPLICATE_ACCOUNT_CODE', status_code=409)

        normal_bal = 'debit' if data['account_type'] in ('asset', 'expense') else 'credit'
        parent = (
            LedgerAccount.objects.filter(id=data['parent_account_id'], tenant=request.tenant).first()
            if data.get('parent_account_id')
            else None
        )
        acc = LedgerAccount.objects.create(
            tenant=request.tenant,
            code=code_clean,
            name=data['name'].strip(),
            description=data.get('description', '').strip(),
            account_type=data['account_type'],
            sub_type=data['sub_type'],
            normal_balance=normal_bal,
            parent_account=parent,
            is_system_control=False,
            allow_direct_posting=data['allow_direct_posting'],
            is_active=True,
        )
        row = next(a for a in build_account_balance_views(request.tenant) if a['id'] == str(acc.id))
        return Response(row, status=status.HTTP_201_CREATED)


class LedgerAccountDetailView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('finance.manage_accounts',)

    @extend_schema(tags=['Finance'], operation_id='tenants_finance_accounts_partial_update', request=UpdateLedgerAccountSerializer, responses={200: OpenApiTypes.OBJECT})
    @transaction.atomic
    def patch(self, request: Request, tenant_id: str, account_id: str) -> Response:
        acc = LedgerAccount.objects.filter(id=account_id, tenant=request.tenant).first()
        if acc is None:
            raise AppBaseException('Ledger account not found.', code='ACCOUNT_NOT_FOUND', status_code=404)
        serializer = UpdateLedgerAccountSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        if acc.is_system_control and data.get('is_active') is False:
            raise AppBaseException('System control accounts cannot be deactivated.', code='CONTROL_ACCOUNT_PROTECTED', status_code=400)
        for f in ('name', 'description', 'is_active', 'allow_direct_posting'):
            if f in data:
                setattr(acc, f, data[f].strip() if isinstance(data[f], str) else data[f])
        acc.save()
        row = next(a for a in build_account_balance_views(request.tenant) if a['id'] == str(acc.id))
        return Response(row, status=status.HTTP_200_OK)


class FiscalPeriodListView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('finance.view_periods', 'finance.view')
    pagination_class = None

    @extend_schema(tags=['Finance'], operation_id='tenants_finance_periods_list', responses={200: FiscalPeriodSerializer(many=True)})
    def get(self, request: Request, tenant_id: str) -> Response:
        ensure_coa_and_periods_bootstrapped(request.tenant)
        qs = FiscalPeriod.objects.filter(tenant=request.tenant).order_by('start_date')
        return Response(FiscalPeriodSerializer(qs, many=True).data, status=status.HTTP_200_OK)


class FiscalPeriodActionView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('finance.manage_periods',)

    @extend_schema(tags=['Finance'], operation_id='tenants_finance_period_action', request=OpenApiTypes.OBJECT, responses={200: FiscalPeriodSerializer})
    @transaction.atomic
    def post(self, request: Request, tenant_id: str, period_id: str, action: str) -> Response:
        period = FiscalPeriod.objects.select_for_update().filter(id=period_id, tenant=request.tenant).first()
        if period is None:
            raise AppBaseException('Accounting period not found.', code='PERIOD_NOT_FOUND', status_code=404)
        actor = request.user.full_name or request.user.email
        if action == 'soft-close':
            period.status = FiscalPeriod.Status.SOFT_CLOSED
            period.closed_by_name = actor
            period.closed_at = timezone.now()
        elif action == 'close':
            drafts = JournalEntry.objects.filter(tenant=request.tenant, period=period, status=JournalEntry.Status.DRAFT).count()
            if drafts > 0:
                raise AppBaseException(f'Post or discard {drafts} draft journal(s) in {period.name} before closing.', code='PERIOD_HAS_DRAFTS', status_code=400)
            period.status = FiscalPeriod.Status.CLOSED
            period.closed_by_name = actor
            period.closed_at = timezone.now()
        elif action == 'reopen':
            period.status = FiscalPeriod.Status.OPEN
            period.reopened_by_name = actor
            period.reopened_at = timezone.now()
        else:
            raise AppBaseException(f'Unsupported period action "{action}".', code='UNSUPPORTED_ACTION', status_code=400)
        if 'notes' in request.data:
            period.notes = str(request.data.get('notes') or '').strip()
        period.save()
        return Response(FiscalPeriodSerializer(period).data, status=status.HTTP_200_OK)


class JournalEntryListCreateView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {'GET': ('finance.view_journals', 'finance.view'), 'POST': ('finance.create_journal',)}

    @extend_schema(
        tags=['Finance'],
        operation_id='tenants_finance_journals_list',
        parameters=[
            OpenApiParameter('search', str, required=False),
            OpenApiParameter('status', str, required=False),
            OpenApiParameter('entryKind', str, required=False),
            OpenApiParameter('dateFrom', str, required=False),
            OpenApiParameter('dateTo', str, required=False),
            OpenApiParameter('page', int, required=False),
            OpenApiParameter('pageSize', int, required=False),
        ],
        responses={200: JournalEntrySerializer(many=True)},
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        ensure_coa_and_periods_bootstrapped(request.tenant)
        qs = (
            JournalEntry.objects.filter(tenant=request.tenant)
            .select_related('period', 'reversed_journal')
            .prefetch_related('lines__account', 'reversed_by_entries')
        )
        search = (request.query_params.get('search') or '').strip()
        j_status = (request.query_params.get('status') or 'all').strip()
        j_kind = (request.query_params.get('entryKind') or 'all').strip()
        date_from = (request.query_params.get('dateFrom') or '').strip()
        date_to = (request.query_params.get('dateTo') or '').strip()

        if search:
            qs = qs.filter(Q(journal_number__icontains=search) | Q(memo__icontains=search) | Q(reference__icontains=search) | Q(source_document_number__icontains=search))
        if j_status != 'all':
            qs = qs.filter(status=j_status)
        if j_kind != 'all':
            qs = qs.filter(entry_kind=j_kind)
        if date_from:
            qs = qs.filter(entry_date__gte=date_from)
        if date_to:
            qs = qs.filter(entry_date__lte=date_to)

        paginator = StandardResultsSetPagination()
        page = paginator.paginate_queryset(qs, request)
        return paginator.get_paginated_response(JournalEntrySerializer(page, many=True).data)

    @extend_schema(tags=['Finance'], operation_id='tenants_finance_journals_create', request=CreateManualJournalSerializer, responses={201: JournalEntrySerializer})
    @transaction.atomic
    def post(self, request: Request, tenant_id: str) -> Response:
        ensure_coa_and_periods_bootstrapped(request.tenant)
        serializer = CreateManualJournalSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        post_now = bool(data.get('post_immediately', True))
        if post_now and not request.membership.is_owner and 'finance.post_journal' not in request.tenant_permissions:
            raise AppBaseException('Posting journals requires finance.post_journal permission.', code='PERMISSION_DENIED', status_code=403)

        acc_ids = [l['account_id'] for l in data['lines']]
        acc_map = {a.id: a for a in LedgerAccount.objects.filter(tenant=request.tenant, id__in=acc_ids)}
        lines_payload = []
        for l in data['lines']:
            acc = acc_map.get(l['account_id'])
            if acc is None:
                raise AppBaseException('Referenced ledger account not found.', code='ACCOUNT_NOT_FOUND', status_code=400)
            p_name = ''
            p_id = l.get('party_id')
            p_type = l.get('party_type') or ''
            if p_type == 'customer' and p_id:
                cust = Customer.objects.filter(id=p_id, tenant=request.tenant).first()
                if cust:
                    p_name = cust.name
            elif p_type == 'supplier' and p_id:
                sup = Supplier.objects.filter(id=p_id, tenant=request.tenant).first()
                if sup:
                    p_name = sup.name

            lines_payload.append(
                {
                    'account': acc,
                    'debit_minor': to_minor(l['debit_amount']),
                    'credit_minor': to_minor(l['credit_amount']),
                    'description': l.get('description', ''),
                    'party_type': p_type,
                    'party_id': p_id,
                    'party_name': p_name,
                }
            )

        has_override = request.membership.is_owner or 'finance.manage_periods' in request.tenant_permissions
        je = create_journal_entry(
            tenant=request.tenant,
            entry_date=data['entry_date'],
            entry_kind=JournalEntry.EntryKind.STANDARD,
            memo=data['memo'].strip(),
            lines=lines_payload,
            reference=data.get('reference', '').strip(),
            idempotency_key=extract_idempotency_key(request, data),
            post_immediately=post_now,
            allow_soft_closed_override=bool(data.get('allow_soft_closed_override')),
            has_period_override_perm=has_override,
            enforce_direct_post_rule=True,
            actor_name=request.user.full_name or request.user.email,
        )
        je = JournalEntry.objects.filter(id=je.id).select_related('period', 'reversed_journal').prefetch_related('lines__account', 'reversed_by_entries').get()
        return Response(JournalEntrySerializer(je).data, status=status.HTTP_201_CREATED)


class JournalEntryDetailView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('finance.view_journals', 'finance.view')

    @extend_schema(tags=['Finance'], operation_id='tenants_finance_journals_retrieve', responses={200: JournalEntrySerializer})
    def get(self, request: Request, tenant_id: str, journal_id: str) -> Response:
        je = (
            JournalEntry.objects.filter(id=journal_id, tenant=request.tenant)
            .select_related('period', 'reversed_journal')
            .prefetch_related('lines__account', 'reversed_by_entries')
            .first()
        )
        if je is None:
            raise AppBaseException('Journal entry not found.', code='JOURNAL_NOT_FOUND', status_code=404)
        return Response(JournalEntrySerializer(je).data, status=status.HTTP_200_OK)


class JournalEntryActionView(APIView):
    permission_classes = [HasTenantPermission]

    def get_permissions(self):
        action = self.kwargs.get('action', '')
        if action == 'post':
            self.required_permissions = ('finance.post_journal',)
        elif action == 'reverse':
            self.required_permissions = ('finance.reverse_journal',)
        else:
            self.required_permissions = ('finance.create_journal',)
        return super().get_permissions()

    @extend_schema(tags=['Finance'], operation_id='tenants_finance_journal_action', request=OpenApiTypes.OBJECT, responses={200: OpenApiTypes.OBJECT})
    @transaction.atomic
    def post(self, request: Request, tenant_id: str, journal_id: str, action: str) -> Response:
        je = JournalEntry.objects.filter(id=journal_id, tenant=request.tenant).first()
        if je is None:
            raise AppBaseException('Journal entry not found.', code='JOURNAL_NOT_FOUND', status_code=404)

        has_override = request.membership.is_owner or 'finance.manage_periods' in request.tenant_permissions
        actor = request.user.full_name or request.user.email

        if action == 'post':
            override = bool(request.data.get('allowSoftClosedOverride') or request.data.get('allow_soft_closed_override'))
            je = post_draft_journal(journal=je, actor_name=actor, allow_soft_closed_override=override, has_period_override_perm=has_override)
            je = JournalEntry.objects.filter(id=je.id).select_related('period', 'reversed_journal').prefetch_related('lines__account', 'reversed_by_entries').get()
            return Response(JournalEntrySerializer(je).data, status=status.HTTP_200_OK)
        elif action == 'reverse':
            ser = ReverseJournalSerializer(data=request.data)
            ser.is_valid(raise_exception=True)
            vd = ser.validated_data
            rev = reverse_posted_journal(
                journal=je,
                reversal_date=vd['reversal_date'],
                reason=vd['reason'].strip(),
                actor_name=actor,
                allow_soft_closed_override=vd['allow_soft_closed_override'],
                has_period_override_perm=has_override,
            )
            orig_refreshed = JournalEntry.objects.filter(id=je.id).select_related('period', 'reversed_journal').prefetch_related('lines__account', 'reversed_by_entries').get()
            rev_refreshed = JournalEntry.objects.filter(id=rev.id).select_related('period', 'reversed_journal').prefetch_related('lines__account', 'reversed_by_entries').get()
            return Response(
                {
                    'original': JournalEntrySerializer(orig_refreshed).data,
                    'reversal': JournalEntrySerializer(rev_refreshed).data,
                },
                status=status.HTTP_200_OK,
            )
        elif action == 'discard':
            if je.status != JournalEntry.Status.DRAFT:
                raise AppBaseException('Posted or reversed journals are immutable and cannot be deleted; use reversal instead.', code='JOURNAL_IMMUTABLE', status_code=409)
            je.delete()
            return Response({'success': True}, status=status.HTTP_200_OK)
        else:
            raise AppBaseException(f'Unsupported journal action "{action}".', code='UNSUPPORTED_ACTION', status_code=400)


class GeneralLedgerReportView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('finance.view_reports', 'finance.view')

    @extend_schema(
        tags=['Finance'],
        operation_id='tenants_finance_reports_general_ledger',
        parameters=[OpenApiParameter('accountId', str, required=False), OpenApiParameter('dateFrom', str, required=False), OpenApiParameter('dateTo', str, required=False)],
        responses={200: OpenApiTypes.OBJECT},
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        d_from = _parse_date(request.query_params.get('dateFrom'), timezone.localdate().replace(day=1)) if request.query_params.get('dateFrom') else None
        d_to = _parse_date(request.query_params.get('dateTo'), timezone.localdate()) if request.query_params.get('dateTo') else None
        return Response(build_general_ledger(request.tenant, account_id=request.query_params.get('accountId'), date_from=d_from, date_to=d_to), status=status.HTTP_200_OK)


class TrialBalanceReportView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('finance.view_reports', 'finance.view')

    @extend_schema(
        tags=['Finance'],
        operation_id='tenants_finance_reports_trial_balance',
        parameters=[OpenApiParameter('asOfDate', str, required=False), OpenApiParameter('periodId', str, required=False)],
        responses={200: OpenApiTypes.OBJECT},
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        as_of = _parse_date(request.query_params.get('asOfDate'), timezone.localdate())
        return Response(build_trial_balance(request.tenant, as_of_date=as_of, period_id=request.query_params.get('periodId')), status=status.HTTP_200_OK)


class FinancialStatementsReportView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('finance.view_reports', 'finance.view')

    @extend_schema(
        tags=['Finance'],
        operation_id='tenants_finance_reports_statements',
        parameters=[OpenApiParameter('dateFrom', str, required=False), OpenApiParameter('dateTo', str, required=False)],
        responses={200: OpenApiTypes.OBJECT},
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        today = timezone.localdate()
        d_from = _parse_date(request.query_params.get('dateFrom'), today.replace(month=1, day=1))
        d_to = _parse_date(request.query_params.get('dateTo'), today)
        return Response(build_financial_statements(request.tenant, date_from=d_from, date_to=d_to), status=status.HTTP_200_OK)


class CashFlowStatementView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('finance.view_reports', 'finance.view')

    @extend_schema(
        tags=['Finance'],
        operation_id='tenants_finance_reports_cash_flow',
        parameters=[OpenApiParameter('dateFrom', str, required=False), OpenApiParameter('dateTo', str, required=False)],
        responses={200: OpenApiTypes.OBJECT},
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        today = timezone.localdate()
        d_from = _parse_date(request.query_params.get('dateFrom'), today.replace(month=1, day=1))
        d_to = _parse_date(request.query_params.get('dateTo'), today)
        stmts = build_financial_statements(request.tenant, date_from=d_from, date_to=d_to)
        return Response(stmts['cash_flow_statement'], status=status.HTTP_200_OK)


class SubledgerSummaryView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('finance.view_subledgers', 'finance.view')

    @extend_schema(
        tags=['Finance'],
        operation_id='tenants_finance_subledgers_retrieve',
        parameters=[OpenApiParameter('type', str, required=False), OpenApiParameter('asOfDate', str, required=False)],
        responses={200: OpenApiTypes.OBJECT},
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        sub_type = (request.query_params.get('type') or 'receivable').strip()
        if sub_type not in ('receivable', 'payable'):
            sub_type = 'receivable'
        as_of = _parse_date(request.query_params.get('asOfDate'), timezone.localdate())
        return Response(build_subledger_summary(request.tenant, sub_type=sub_type, as_of_date=as_of), status=status.HTTP_200_OK)


class BankAccountListCreateView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {'GET': ('finance.view',), 'POST': ('finance.manage_bank_accounts',)}
    pagination_class = None

    def _serialize_accounts(self, tenant) -> list[dict]:
        ensure_coa_and_periods_bootstrapped(tenant)
        accts = list(CashBankAccount.objects.filter(tenant=tenant).select_related('gl_account'))
        bal_map = {a['id']: a for a in build_account_balance_views(tenant)}
        out = []
        for cb in accts:
            gl_bal = bal_map.get(str(cb.gl_account_id), {})
            bal_minor = int(gl_bal.get('net_balance_minor') or 0)
            unrec = cb.statement_lines.filter(status=BankStatementLine.Status.UNMATCHED).count()
            out.append(
                {
                    'id': str(cb.id),
                    'tenant_id': str(cb.tenant_id),
                    'account_name': cb.account_name,
                    'account_kind': cb.account_kind,
                    'bank_name': cb.bank_name or None,
                    'account_number_masked': cb.account_number_masked or None,
                    'ifsc_code': cb.ifsc_code or None,
                    'gl_account_id': str(cb.gl_account_id),
                    'gl_account_code': cb.gl_account.code,
                    'gl_account_name': cb.gl_account.name,
                    'is_default': cb.is_default,
                    'status': cb.status,
                    'book_balance_minor': bal_minor,
                    'book_balance': minor_to_str(bal_minor),
                    'unreconciled_statement_count': unrec,
                    'created_at': cb.created_at.isoformat(),
                }
            )
        return out

    @extend_schema(tags=['Finance'], operation_id='tenants_finance_bank_accounts_list', responses={200: OpenApiTypes.OBJECT})
    def get(self, request: Request, tenant_id: str) -> Response:
        return Response(self._serialize_accounts(request.tenant), status=status.HTTP_200_OK)

    @extend_schema(tags=['Finance'], operation_id='tenants_finance_bank_accounts_create', request=CreateCashBankAccountSerializer, responses={201: OpenApiTypes.OBJECT})
    @transaction.atomic
    def post(self, request: Request, tenant_id: str) -> Response:
        ensure_coa_and_periods_bootstrapped(request.tenant)
        ser = CreateCashBankAccountSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        d = ser.validated_data
        gl_acc = LedgerAccount.objects.filter(id=d['gl_account_id'], tenant=request.tenant, sub_type='cash_and_bank').first()
        if gl_acc is None:
            raise AppBaseException('Valid Cash & Bank GL account is required.', code='INVALID_GL_ACCOUNT', status_code=400)
        if d.get('is_default'):
            CashBankAccount.objects.filter(tenant=request.tenant, is_default=True).update(is_default=False)
        cb = CashBankAccount.objects.create(
            tenant=request.tenant,
            account_name=d['account_name'].strip(),
            account_kind=d['account_kind'],
            bank_name=d.get('bank_name', '').strip(),
            account_number_masked=d.get('account_number_masked', '').strip(),
            ifsc_code=d.get('ifsc_code', '').strip().upper(),
            gl_account=gl_acc,
            is_default=bool(d.get('is_default')),
        )
        row = next(a for a in self._serialize_accounts(request.tenant) if a['id'] == str(cb.id))
        return Response(row, status=status.HTTP_201_CREATED)


class BankAccountDetailView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('finance.manage_bank_accounts',)

    @extend_schema(tags=['Finance'], operation_id='tenants_finance_bank_accounts_partial_update', request=OpenApiTypes.OBJECT, responses={200: OpenApiTypes.OBJECT})
    @transaction.atomic
    def patch(self, request: Request, tenant_id: str, account_id: str) -> Response:
        cb = CashBankAccount.objects.filter(id=account_id, tenant=request.tenant).first()
        if cb is None:
            raise AppBaseException('Bank/Cash account not found.', code='BANK_ACCOUNT_NOT_FOUND', status_code=404)
        for f in ('account_name', 'bank_name', 'account_number_masked', 'ifsc_code', 'status'):
            if f in request.data:
                setattr(cb, f, str(request.data[f]).strip())
        if request.data.get('is_default') or request.data.get('isDefault'):
            CashBankAccount.objects.filter(tenant=request.tenant, is_default=True).exclude(id=cb.id).update(is_default=False)
            cb.is_default = True
        cb.save()
        row = next(a for a in BankAccountListCreateView()._serialize_accounts(request.tenant) if a['id'] == str(cb.id))
        return Response(row, status=status.HTTP_200_OK)


class StatementLineListCreateView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {'GET': ('finance.view', 'finance.reconcile'), 'POST': ('finance.reconcile',)}
    pagination_class = None

    @extend_schema(
        tags=['Finance'],
        operation_id='tenants_finance_reconciliation_lines_list',
        parameters=[OpenApiParameter('bankAccountId', str, required=False)],
        responses={200: OpenApiTypes.OBJECT},
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        qs = (
            BankStatementLine.objects.filter(tenant=request.tenant)
            .select_related('matched_journal')
            .order_by('-statement_date', '-created_at')
        )
        ba_id = (request.query_params.get('bankAccountId') or '').strip()
        if ba_id and ba_id != 'all':
            qs = qs.filter(bank_account_id=ba_id)

        matched_journal_ids = list(
            BankStatementLine.objects.filter(
                tenant=request.tenant,
                status=BankStatementLine.Status.MATCHED,
                matched_journal__isnull=False,
            ).values_list('matched_journal_id', flat=True)
        )
        ba_qs = CashBankAccount.objects.filter(tenant=request.tenant)
        if ba_id and ba_id != 'all':
            ba_qs = ba_qs.filter(id=ba_id)
        bank_gl_ids = list(ba_qs.values_list('gl_account_id', flat=True))

        candidate_journals = (
            JournalEntry.objects.filter(
                tenant=request.tenant,
                status=JournalEntry.Status.POSTED,
                lines__account_id__in=bank_gl_ids,
            )
            .exclude(id__in=matched_journal_ids)
            .distinct()
            .select_related('period', 'reversed_journal')
            .prefetch_related('lines__account', 'reversed_by_entries')
            .order_by('-entry_date', '-created_at')
        )

        return Response(
            {
                'lines': BankStatementLineSerializer(qs, many=True).data,
                'candidate_journals': JournalEntrySerializer(candidate_journals, many=True).data,
            },
            status=status.HTTP_200_OK,
        )

    @extend_schema(tags=['Finance'], operation_id='tenants_finance_reconciliation_lines_create', request=CreateStatementLineSerializer, responses={201: BankStatementLineSerializer})
    @transaction.atomic
    def post(self, request: Request, tenant_id: str) -> Response:
        ser = CreateStatementLineSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        d = ser.validated_data
        ba = CashBankAccount.objects.filter(id=d['bank_account_id'], tenant=request.tenant).first()
        if ba is None:
            raise AppBaseException('Bank account not found.', code='BANK_ACCOUNT_NOT_FOUND', status_code=404)
        line = BankStatementLine.objects.create(
            tenant=request.tenant,
            bank_account=ba,
            statement_date=d['statement_date'],
            description=d['description'].strip(),
            reference=d.get('reference', '').strip(),
            direction=d['direction'],
            amount_minor=to_minor(d['amount']),
        )
        return Response(BankStatementLineSerializer(line).data, status=status.HTTP_201_CREATED)


class StatementLineActionView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('finance.reconcile',)

    @extend_schema(tags=['Finance'], operation_id='tenants_finance_reconciliation_line_action', request=OpenApiTypes.OBJECT, responses={200: BankStatementLineSerializer})
    @transaction.atomic
    def post(self, request: Request, tenant_id: str, line_id: str, action: str) -> Response:
        line = BankStatementLine.objects.select_for_update(of=('self',)).filter(id=line_id, tenant=request.tenant).select_related('bank_account__gl_account').first()
        if line is None:
            raise AppBaseException('Statement line not found.', code='STATEMENT_LINE_NOT_FOUND', status_code=404)

        if action == 'match':
            if line.status == BankStatementLine.Status.MATCHED:
                raise AppBaseException('Statement line is already matched to a journal entry.', code='STATEMENT_LINE_ALREADY_RECONCILED', status_code=409)
            je_id = request.data.get('journal_id') or request.data.get('journalId')
            je = JournalEntry.objects.filter(id=je_id, tenant=request.tenant, status=JournalEntry.Status.POSTED).prefetch_related('lines').first()
            if je is None:
                raise AppBaseException('Posted journal entry not found.', code='JOURNAL_NOT_FOUND', status_code=404)
            if BankStatementLine.objects.filter(tenant=request.tenant, status=BankStatementLine.Status.MATCHED, matched_journal=je).exists():
                raise AppBaseException(f'Journal "{je.journal_number}" is already matched to another statement line.', code='JOURNAL_ALREADY_MATCHED', status_code=409)
            gl_acc_id = line.bank_account.gl_account_id
            touches_bank = je.lines.filter(account_id=gl_acc_id).exists()
            if not touches_bank:
                raise AppBaseException(f'Journal "{je.journal_number}" does not post to bank GL account {line.bank_account.gl_account.code}.', code='BANK_ACCOUNT_MISMATCH', status_code=400)

            line.status = BankStatementLine.Status.MATCHED
            line.matched_journal = je
            line.matched_at = timezone.now()
            line.save(update_fields=['status', 'matched_journal', 'matched_at', 'updated_at'])
        elif action == 'unmatch':
            line.status = BankStatementLine.Status.UNMATCHED
            line.matched_journal = None
            line.matched_at = None
            line.save(update_fields=['status', 'matched_journal', 'matched_at', 'updated_at'])
        elif action == 'exclude':
            if line.status == BankStatementLine.Status.MATCHED:
                raise AppBaseException('Unmatch statement line before excluding.', code='STATEMENT_LINE_ALREADY_RECONCILED', status_code=409)
            line.status = BankStatementLine.Status.EXCLUDED
            line.save(update_fields=['status', 'updated_at'])
        else:
            raise AppBaseException(f'Unsupported reconciliation action "{action}".', code='UNSUPPORTED_ACTION', status_code=400)
        return Response(BankStatementLineSerializer(line).data, status=status.HTTP_200_OK)


class ExpenseVoucherListCreateView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = {'GET': ('finance.view_expenses', 'finance.view'), 'POST': ('finance.manage_expenses',)}
    pagination_class = None

    @extend_schema(tags=['Finance'], operation_id='tenants_finance_expenses_list', responses={200: ExpenseVoucherSerializer(many=True)})
    def get(self, request: Request, tenant_id: str) -> Response:
        qs = ExpenseVoucher.objects.filter(tenant=request.tenant).select_related('category_account', 'payment_account', 'posted_journal')
        return Response(ExpenseVoucherSerializer(qs, many=True).data, status=status.HTTP_200_OK)

    @extend_schema(tags=['Finance'], operation_id='tenants_finance_expenses_create', request=CreateExpenseVoucherSerializer, responses={201: ExpenseVoucherSerializer})
    @transaction.atomic
    def post(self, request: Request, tenant_id: str) -> Response:
        ensure_coa_and_periods_bootstrapped(request.tenant)
        ser = CreateExpenseVoucherSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        d = ser.validated_data

        cat_acc = LedgerAccount.objects.filter(id=d['category_account_id'], tenant=request.tenant, account_type='expense').first()
        if cat_acc is None:
            raise AppBaseException('Valid expense ledger account is required.', code='INVALID_EXPENSE_ACCOUNT', status_code=400)

        pay_acc = (
            CashBankAccount.objects.filter(id=d['payment_account_id'], tenant=request.tenant).first()
            if d.get('payment_account_id')
            else CashBankAccount.objects.filter(tenant=request.tenant, is_default=True).first()
        )
        sup = Supplier.objects.filter(id=d['supplier_id'], tenant=request.tenant).first() if d.get('supplier_id') else None

        taxable_m = to_minor(d['taxable_amount'])
        gst_rate = Decimal(d['gst_rate'])
        total_tax_m = int((Decimal(taxable_m) * gst_rate / Decimal('100')).to_integral_value()) if d['tax_eligible_for_itc'] or d['gst_rate'] > 0 else 0
        if d['supply_type'] == 'inter_state':
            c_m, s_m, i_m = 0, 0, total_tax_m
        else:
            c_m = total_tax_m // 2
            s_m = total_tax_m - c_m
            i_m = 0
        tot_m = taxable_m + c_m + s_m + i_m

        post_now = bool(d.get('post_immediately', True))
        if post_now and not request.membership.is_owner and 'finance.approve_expenses' not in request.tenant_permissions:
            post_now = False

        exp = ExpenseVoucher.objects.create(
            tenant=request.tenant,
            voucher_number=next_document_number(request.tenant, 'EXP', d['expense_date']),
            expense_date=d['expense_date'],
            category_account=cat_acc,
            vendor_name=d['vendor_name'].strip(),
            vendor_gstin=d.get('vendor_gstin', ''),
            supplier=sup,
            description=d['description'].strip(),
            supply_type=d['supply_type'],
            gst_rate=d['gst_rate'],
            tax_eligible_for_itc=d['tax_eligible_for_itc'],
            taxable_minor=taxable_m,
            cgst_minor=c_m,
            sgst_minor=s_m,
            igst_minor=i_m,
            total_minor=tot_m,
            settlement_mode=d['settlement_mode'],
            payment_account=pay_acc,
            status=ExpenseVoucher.Status.POSTED if post_now else ExpenseVoucher.Status.DRAFT,
            created_by_name=request.user.full_name or request.user.email,
            approved_by_name=(request.user.full_name or request.user.email) if post_now else '',
        )
        if post_now:
            je = post_expense_voucher_journal(exp, request.user.full_name or request.user.email)
            exp.posted_journal = je
            exp.save(update_fields=['posted_journal', 'updated_at'])
            if exp.settlement_mode == ExpenseVoucher.SettlementMode.ACCOUNTS_PAYABLE and sup is not None:
                Supplier.objects.filter(id=sup.id).update(outstanding_balance=F('outstanding_balance') + Decimal(minor_to_str(tot_m)))

        exp = ExpenseVoucher.objects.filter(id=exp.id).select_related('category_account', 'payment_account', 'posted_journal').get()
        return Response(ExpenseVoucherSerializer(exp).data, status=status.HTTP_201_CREATED)


class ExpenseVoucherActionView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('finance.approve_expenses',)

    @extend_schema(tags=['Finance'], operation_id='tenants_finance_expense_action', request=OpenApiTypes.OBJECT, responses={200: ExpenseVoucherSerializer})
    @transaction.atomic
    def post(self, request: Request, tenant_id: str, expense_id: str, action: str) -> Response:
        exp = ExpenseVoucher.objects.select_for_update(of=('self',)).filter(id=expense_id, tenant=request.tenant).select_related('category_account', 'payment_account__gl_account', 'supplier').first()
        if exp is None:
            raise AppBaseException('Expense voucher not found.', code='EXPENSE_NOT_FOUND', status_code=404)
        actor = request.user.full_name or request.user.email
        if action == 'approve':
            if exp.status != ExpenseVoucher.Status.DRAFT:
                raise AppBaseException('Only draft expenses can be approved.', code='INVALID_STATUS', status_code=400)
            exp.status = ExpenseVoucher.Status.APPROVED
            exp.approved_by_name = actor
            exp.save()
        elif action == 'post':
            if exp.status == ExpenseVoucher.Status.POSTED:
                return Response(ExpenseVoucherSerializer(exp).data, status=status.HTTP_200_OK)
            if exp.status == ExpenseVoucher.Status.CANCELLED:
                raise AppBaseException('Cancelled expenses cannot be posted.', code='INVALID_STATUS', status_code=400)
            je = post_expense_voucher_journal(exp, actor)
            exp.status = ExpenseVoucher.Status.POSTED
            exp.posted_journal = je
            if not exp.approved_by_name:
                exp.approved_by_name = actor
            exp.save()
            if exp.settlement_mode == ExpenseVoucher.SettlementMode.ACCOUNTS_PAYABLE and exp.supplier_id:
                Supplier.objects.filter(id=exp.supplier_id).update(outstanding_balance=F('outstanding_balance') + Decimal(minor_to_str(exp.total_minor)))
        elif action == 'cancel':
            if exp.status == ExpenseVoucher.Status.POSTED:
                raise AppBaseException('Posted expense vouchers cannot be cancelled; reverse the posted journal instead.', code='EXPENSE_ALREADY_POSTED', status_code=409)
            exp.status = ExpenseVoucher.Status.CANCELLED
            exp.save()
        else:
            raise AppBaseException(f'Unsupported action "{action}".', code='UNSUPPORTED_ACTION', status_code=400)
        exp = ExpenseVoucher.objects.filter(id=exp.id).select_related('category_account', 'payment_account', 'posted_journal').get()
        return Response(ExpenseVoucherSerializer(exp).data, status=status.HTTP_200_OK)


class GstTaxSummaryView(APIView):
    permission_classes = [HasTenantPermission]
    required_permissions = ('finance.view_tax_reports', 'finance.view')

    @extend_schema(
        tags=['Finance'],
        operation_id='tenants_finance_tax_gst_summary',
        parameters=[OpenApiParameter('dateFrom', str, required=False), OpenApiParameter('dateTo', str, required=False)],
        responses={200: OpenApiTypes.OBJECT},
    )
    def get(self, request: Request, tenant_id: str) -> Response:
        today = timezone.localdate()
        d_from = _parse_date(request.query_params.get('dateFrom'), today.replace(month=1, day=1))
        d_to = _parse_date(request.query_params.get('dateTo'), today)
        return Response(build_gst_tax_report(request.tenant, date_from=d_from, date_to=d_to), status=status.HTTP_200_OK)
