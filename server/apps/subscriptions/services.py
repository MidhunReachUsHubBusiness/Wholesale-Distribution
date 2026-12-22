from datetime import timedelta

from django.db import transaction
from django.utils import timezone

from .models import PlatformIntegration, SubscriptionPlan, TenantSubscription

DEFAULT_PLANS: tuple[dict, ...] = (
    {
        'code': 'plan-starter',
        'name': 'Starter',
        'monthly_price_label': 'INR 2,999/mo',
        'max_employees': 'Up to 10 employees',
        'max_branches': '1 branch',
        'max_employees_limit': 10,
        'max_branches_limit': 1,
        'enabled_features': ['fulfilment', 'double_entry_accounting'],
        'highlights': [
            'Core catalog, warehouse & stock movements',
            'Purchasing, sales orders & tax invoicing',
            'Double-entry general ledger & trial balance',
        ],
    },
    {
        'code': 'plan-growth',
        'name': 'Growth',
        'monthly_price_label': 'INR 7,999/mo',
        'max_employees': 'Up to 50 employees',
        'max_branches': 'Up to 5 branches',
        'max_employees_limit': 50,
        'max_branches_limit': 5,
        'enabled_features': [
            'inventory_batches',
            'fulfilment',
            'double_entry_accounting',
            'logistics',
            'automation',
            'analytics_executive',
        ],
        'highlights': [
            'Batch & expiry tracking across multiple warehouses',
            'Logistics delivery tasks, routes & POD tracking',
            'Event-driven workflow automation & executive analytics',
        ],
    },
    {
        'code': 'plan-enterprise',
        'name': 'Enterprise',
        'monthly_price_label': 'INR 19,999/mo',
        'max_employees': 'Unlimited employees (999)',
        'max_branches': 'Unlimited branches (100)',
        'max_employees_limit': 999,
        'max_branches_limit': 100,
        'enabled_features': [
            'inventory_batches',
            'fulfilment',
            'double_entry_accounting',
            'logistics',
            'automation',
            'analytics_executive',
            'analytics_forecasting',
            'custom_reports',
        ],
        'highlights': [
            'Demand forecasting & automated reorder planning',
            'Custom report builder & scheduled CSV/JSON exports',
            'Multi-branch governance & dedicated audit logs',
        ],
    },
)

DEFAULT_INTEGRATIONS: tuple[dict, ...] = (
    {
        'key': 'whatsapp_mock',
        'name': 'WhatsApp Business Cloud API',
        'category': PlatformIntegration.Category.MESSAGING,
        'status': PlatformIntegration.Status.MOCK_ACTIVE,
        'is_mock_integration': True,
        'description': 'Configured provider boundary for order dispatch and payment alerts.',
    },
    {
        'key': 'smtp_email_mock',
        'name': 'Transactional Email (SMTP / SES)',
        'category': PlatformIntegration.Category.MESSAGING,
        'status': PlatformIntegration.Status.MOCK_ACTIVE,
        'is_mock_integration': True,
        'description': 'Configured mailer boundary for invitations, OTP verification, and scheduled reports.',
    },
    {
        'key': 'sms_gateway_mock',
        'name': 'DLT SMS Gateway',
        'category': PlatformIntegration.Category.MESSAGING,
        'status': PlatformIntegration.Status.MOCK_ACTIVE,
        'is_mock_integration': True,
        'description': 'Configured SMS notification boundary.',
    },
    {
        'key': 'payment_gateway_razorpay_mock',
        'name': 'Razorpay / Stripe Subscription Billing',
        'category': PlatformIntegration.Category.BILLING,
        'status': PlatformIntegration.Status.NOT_CONNECTED,
        'is_mock_integration': True,
        'description': 'External billing webhook integration (mock mode until live merchant keys are supplied).',
    },
)


def ensure_default_plans_seeded() -> list[SubscriptionPlan]:
    existing = {p.name: p for p in SubscriptionPlan.objects.all()}
    for item in DEFAULT_PLANS:
        if item['name'] not in existing:
            SubscriptionPlan.objects.create(**item)
    return list(SubscriptionPlan.objects.all().order_by('max_employees_limit', 'name'))


def ensure_default_integrations_seeded() -> list[PlatformIntegration]:
    existing = {i.key: i for i in PlatformIntegration.objects.all()}
    for item in DEFAULT_INTEGRATIONS:
        if item['key'] not in existing:
            PlatformIntegration.objects.create(**item)
    return list(PlatformIntegration.objects.all().order_by('key'))


@transaction.atomic
def ensure_tenant_subscription(tenant) -> TenantSubscription:
    ensure_default_plans_seeded()
    existing = TenantSubscription.objects.select_related('plan').filter(tenant=tenant).first()
    if existing is not None:
        return existing

    plan = (
        SubscriptionPlan.objects.filter(name=tenant.plan_name).first()
        or SubscriptionPlan.objects.order_by('max_employees_limit').first()
    )
    billing_status = (
        TenantSubscription.BillingStatus.SUSPENDED
        if tenant.status == 'suspended'
        else TenantSubscription.BillingStatus.ACTIVE_MOCK
    )
    return TenantSubscription.objects.create(
        tenant=tenant,
        plan=plan,
        billing_status=billing_status,
        billing_cycle=TenantSubscription.BillingCycle.MONTHLY,
        seat_limit=plan.max_employees_limit,
        branch_limit=plan.max_branches_limit,
        renewal_date=(timezone.localdate() + timedelta(days=30)),
        is_mock_billing=True,
    )
