# Phase 6 Intelligence, Analytics, Forecasting & Platform Monitoring

Implementation modules: `server/apps/analytics/` and `server/apps/subscriptions/views.py` (`PlatformMetricsView`, `PlatformUsageMonitoringView`).

## 1. Financial & Operational Source-of-Truth Rules

1. **Executive & Financial Analytics**: `glRecognizedRevenue`, `glGrossProfit`, `glNetProfit`, `cashAndBankBalance`, `accountsReceivableControl`, `accountsPayableControl`, and `inventoryValuationWac` derive strictly from Phase 4 GL P&L/Balance Sheet/Cash Flow reports (`JournalLine` rows on `posted` and `reversed` journals). Draft journals, cancelled documents, and zero-dollar warranty replacements (`is_replacement_order=True`) are excluded.
2. **Product Profitability**: Computed as issued invoice line `taxable_value` (net of credit notes) minus `(invoiced_quantity * live InventoryCostLayer.unit_wac_minor)`. Exposed `limitationNote` clarifies that live running WAC is used rather than frozen per-invoice historical lot cost layers.
3. **Methodology Transparency**: Every analytics endpoint returns a structured `methodology` object containing `formulaNote`, `dateBasis`, `includedStatuses`, `excludedStatuses`, `currency`, `timezone`, `calculatedBy: 'django_orm_and_gl_engine'`, and `limitationNote` where applicable.

## 2. Deterministic Demand Forecasting & Reorder Recommendations

Endpoint: `GET /api/v1/tenants/{tenant_id}/analytics/forecasting/` (`analytics.view_forecasting`)

- **Outward Run Rate**: Sums non-draft, non-cancelled, non-replacement `SalesOrderItem` quantities across `[asOfDate - (lookbackDays - 1), asOfDate]` (`lookbackDays` clamped to `7..90`).
- **Formulas**:
  - `avgDailyDemand = observedOutwardUnits / lookbackDays`
  - `daysOfCover = availableStock / avgDailyDemand` (null when `avgDailyDemand == 0`)
  - `recommendedOrderQty = max(0, ceil(targetCoverDays * avgDailyDemand + minStockLevel - availableStock - incomingOnOrderQty))` (or fallback `max(0, ceil(2 * reorderLevel - available - incoming))` when `avgDailyDemand == 0` and `available <= reorderLevel`).
- **Confidence Calibration**: Explicitly labeled `insufficient_history` (0 sales), `low_limited_history` (`< 10` active sales days or `lookbackDays < 30`), or `moderate`; never claims ML/ARIMA accuracy.

## 3. Allowlisted Custom Report Builder & Supabase Exports

- **Catalog & Row Cap**: Six datasets (`sales_orders`, `sales_invoices`, `purchase_orders`, `inventory_stock`, `deliveries`, `general_ledger`) capped at `MAX_CUSTOM_REPORT_ROWS = 1000`. Non-allowlisted column keys fail `400 INVALID_REPORT_FIELD`.
- **Double RBAC**: Requires `analytics.build_reports` / `analytics.export_reports` **plus** the dataset's domain read permission (`sales.view`, `purchases.view`, `inventory.view`, `logistics.view`, or `finance.view_reports`).
- **Persistent Export Files**: `POST .../analytics/reports/export/` generates CSV/JSON, uploads bytes to Supabase Storage (`business-private`, category `reports`), creates `CustomReportExport` linked to `StoredFile`, and returns a signed download URL.

## 4. Zero-PII Platform Usage Telemetry

- `GET /api/v1/platform/usage/` and `GET /api/v1/platform/metrics/` require `IsPlatformSuperAdmin`.
- Usage rows expose strictly aggregate operational counts (`employeeCount`, `branchCount`, `warehouseCount`, `skuCount`, `salesOrderCount`, `purchaseOrderCount`, `invoiceCount`, `deliveryTaskCount`, `automationExecutionCount`, `communicationLogCount`, `domainEventCount`, `lastActivityAt`) with no customer PII, contact info, or tenant GL figures.
