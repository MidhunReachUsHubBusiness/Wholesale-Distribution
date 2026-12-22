# Celery Background Jobs, Communications & Future Realtime Readiness

## 1. Celery & Redis Configuration

- **App Definition**: `server/config/celery.py` (`app = Celery('wholesale_distribution')`, `autodiscover_tasks()`).
- **Broker & Backend**: Configured in `server/config/settings/base.py` via `REDIS_URL`, `CELERY_BROKER_URL`, and `CELERY_RESULT_BACKEND` (JSON serialization).
- **Periodic Beat Schedules (`CELERY_BEAT_SCHEDULE`)**:
  - `apps.automation.run_scheduled_automations_periodic` (`3600s` / hourly): Evaluates enabled scheduled rules (`schedule.invoice_overdue`, `schedule.supplier_delivery_delayed`, `schedule.customer_inactive`, `schedule.low_inventory_scan`) across active tenants with composite idempotency keys (`sched:{tenant}:{rule}:{entity}:{date}`).
  - `apps.analytics.run_scheduled_reports_periodic` (`86400s` / daily): Runs enabled `ScheduledReportDefinition` exports and stores outputs in Supabase Storage `business-private`.

## 2. Domain Events & Automation Engine (`server/apps/automation/`)

- Events emitted atomically on core business state transitions (`order.confirmed`, `grn.completed`, `order.dispatched`, `inventory.low_stock`, `delivery.completed`, `delivery.failed`) record immutable `DomainEvent` rows deduplicated by `(tenant, event_key)`.
- Recursion loops are guarded (`MAX_EVENT_RECURSION_DEPTH = 2`, visited rule set).
- `AutomationExecution` enforces `(tenant, idempotency_key)` uniqueness, tracks exponential retry backoff (`RETRYING` -> `next_retry_at`), and exposes `/retry/` and `/cancel/` controls.

## 3. Communications Boundaries (`server/apps/communications/`)

- **Explicit Mock Provider Boundary**: `CommunicationChannelConfig` records (`whatsapp`, `email`, `sms`) carry `is_mock_provider=True` and `provider_mode='mock_simulated'`, and `CommunicationLog` records set `is_mock_delivery=True`. No external SMS/WhatsApp/SMTP carrier credentials are invoked.
- **Safety Controls**:
  - `sanitize_notification_message` redacts GSTINs, PANs, long card/account numbers, and bearer/API tokens before saving notification/log previews.
  - Delivery obeys channel enablement, `TenantNotificationPreference`, and `RecipientConsent` opt-ins (`skipped` when opted out or disabled; `failed` when contact info is missing).

## 4. Future Node.js + Socket.IO Realtime Integration Boundary

No Node.js or Socket.IO runtime is started in this Django backend. Instead, Django provides clean integration hooks for a future external gateway:
- `DomainEvent` includes `correlation_id`, `causation_event_id`, `tenant_id`, `entity_type`, `entity_id`, and `occurred_at`.
- `Notification` records target `(tenant_id, target_user_id | target_role_names)` for instant WebSocket fan-out.
- Redis (`REDIS_URL`) is shared configuration-ready so Django workers or Celery hooks can publish signed room events to Redis Pub/Sub when the Node.js Socket.IO service is deployed.
