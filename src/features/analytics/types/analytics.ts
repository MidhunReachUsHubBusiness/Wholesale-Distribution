import type { DecimalString } from '@/utils/money';

export interface AnalyticsMethodologyMeta {
  formulaNote: string;
  dateBasis: string;
  includedStatuses: string[];
  excludedStatuses: string[];
  currency: string;
  timezone: string;
  calculatedBy: 'mock_analytics_engine_client_side';
  limitationNote?: string;
}

export interface AnalyticsQueryParams {
  dateFrom?: string;
  dateTo?: string;
  asOfDate?: string;
  lookbackDays?: number;
  targetCoverDays?: number;
}

export interface ExecutiveAnalyticsOverview {
  dateFrom: string;
  dateTo: string;
  currency: string;
  timezone: string;
  methodology: AnalyticsMethodologyMeta;
  kpis: {
    glRecognizedRevenue: DecimalString;
    glGrossProfit: DecimalString;
    glNetProfit: DecimalString;
    glGrossMarginPercent: number;
    glNetMarginPercent: number;
    cashAndBankBalance: DecimalString;
    accountsReceivableControl: DecimalString;
    accountsPayableControl: DecimalString;
    inventoryValuationWac: DecimalString;
    bookedSalesOrderValue: DecimalString;
    bookedPurchaseOrderValue: DecimalString;
    deliveryOnTimeCompletionPercent: number;
    totalDeliveriesEvaluated: number;
    automationSuccessRatePercent: number;
  };
  topInsights: BusinessInsightItem[];
}

export interface SalesAnalyticsReport {
  methodology: AnalyticsMethodologyMeta;
  dateFrom: string;
  dateTo: string;
  bookedOrderCount: number;
  bookedOrderValue: DecimalString;
  invoicedRevenueGl: DecimalString;
  creditNoteAdjustments: DecimalString;
  averageOrderValue: DecimalString;
  quotationConversionRatePercent: number;
  dailySeries: Array<{ date: string; bookedValue: number; invoicedValue: number }>;
  byCategory: Array<{ categoryName: string; quantity: number; invoicedNetValue: DecimalString }>;
  byCustomer: Array<{
    customerId: string;
    customerName: string;
    orderCount: number;
    bookedValue: DecimalString;
    invoicedValue: DecimalString;
    outstandingBalance: DecimalString;
  }>;
  topProducts: Array<{
    productId: string;
    sku: string;
    productName: string;
    quantitySold: number;
    invoicedNetValue: DecimalString;
  }>;
}

export interface PurchaseAnalyticsReport {
  methodology: AnalyticsMethodologyMeta;
  dateFrom: string;
  dateTo: string;
  poCount: number;
  committedPoSpend: DecimalString;
  billedSpend: DecimalString;
  debitNoteAdjustments: DecimalString;
  grnAcceptedUnits: number;
  grnRejectedUnits: number;
  overallRejectionRatePercent: number;
  bySupplier: Array<{
    supplierId: string;
    supplierName: string;
    poCount: number;
    committedSpend: DecimalString;
    billedSpend: DecimalString;
    acceptedQty: number;
    rejectedQty: number;
  }>;
}

export interface InventoryAnalyticsReport {
  methodology: AnalyticsMethodologyMeta;
  trackedSkuCount: number;
  sellableUnits: number;
  reservedUnits: number;
  damagedUnits: number;
  totalWacValuation: DecimalString;
  lowStockSkuCount: number;
  outOfStockSkuCount: number;
  expiringSoonBatchCount: number;
  expiredBatchCount: number;
  byWarehouse: Array<{
    warehouseId: string;
    warehouseName: string;
    availableUnits: number;
    reservedUnits: number;
    damagedUnits: number;
    wacValuation: DecimalString;
  }>;
  byCategory: Array<{
    categoryName: string;
    sellableUnits: number;
    wacValuation: DecimalString;
  }>;
}

export interface WarehousePerformanceReport {
  methodology: AnalyticsMethodologyMeta;
  warehouses: Array<{
    warehouseId: string;
    warehouseName: string;
    pickingListsTotal: number;
    pickingCompletedCount: number;
    avgPickingHours: number;
    dispatchesTotal: number;
    deliveriesTotal: number;
    deliveriesCompleted: number;
    deliveriesFailed: number;
    deliveryCompletionRatePercent: number;
  }>;
}

export interface CustomerAnalyticsReport {
  methodology: AnalyticsMethodologyMeta;
  totalCustomers: number;
  activeCustomers: number;
  customersWithOrdersInPeriod: number;
  totalArBalance: DecimalString;
  customersNearCreditLimitCount: number;
  customers: Array<{
    customerId: string;
    customerCode: string;
    customerName: string;
    customerGroup: string;
    ordersCount: number;
    invoicedTotal: DecimalString;
    collectedTotal: DecimalString;
    creditNoteTotal: DecimalString;
    outstandingBalance: DecimalString;
    creditLimit: DecimalString;
    creditUtilizationPercent: number;
    lastOrderDate: string;
  }>;
}

export interface SupplierPerformanceReport {
  methodology: AnalyticsMethodologyMeta;
  suppliers: Array<{
    supplierId: string;
    supplierCode: string;
    supplierName: string;
    poCount: number;
    grnCount: number;
    onTimeGrnCount: number;
    onTimeRatePercent: number;
    acceptedQty: number;
    rejectedQty: number;
    qualityAcceptRatePercent: number;
    fillRatePercent: number;
    billedSpend: DecimalString;
    outstandingPayable: DecimalString;
  }>;
}

export interface FinancialAnalyticsReport {
  methodology: AnalyticsMethodologyMeta;
  dateFrom: string;
  dateTo: string;
  revenueGl: DecimalString;
  cogsGl: DecimalString;
  grossProfitGl: DecimalString;
  operatingExpensesGl: DecimalString;
  netProfitGl: DecimalString;
  grossMarginPercent: number;
  netMarginPercent: number;
  cashBalance: DecimalString;
  arBalance: DecimalString;
  apBalance: DecimalString;
  inventoryAssetBalance: DecimalString;
  currentRatioEstimate: number;
  netCashChangePeriod: DecimalString;
  expenseBreakdown: Array<{
    accountCode: string;
    accountName: string;
    amount: DecimalString;
  }>;
}

export interface ProfitabilityReport {
  methodology: AnalyticsMethodologyMeta;
  totalInvoicedNetValue: DecimalString;
  totalApplicableWacCost: DecimalString;
  totalEstimatedGrossMargin: DecimalString;
  overallMarginPercent: number;
  products: Array<{
    productId: string;
    sku: string;
    productName: string;
    categoryName: string;
    invoicedQty: number;
    netInvoicedRevenue: DecimalString;
    unitWacCost: DecimalString;
    totalWacCost: DecimalString;
    grossMargin: DecimalString;
    marginPercent: number;
  }>;
}

export interface OperationsAnalyticsBundle {
  sales: SalesAnalyticsReport;
  purchasing: PurchaseAnalyticsReport;
  inventory: InventoryAnalyticsReport;
  warehousePerformance: WarehousePerformanceReport;
  customers: CustomerAnalyticsReport;
  suppliers: SupplierPerformanceReport;
  financial: FinancialAnalyticsReport;
  profitability: ProfitabilityReport;
}

export interface DemandReorderRow {
  productId: string;
  sku: string;
  productName: string;
  warehouseId: string;
  warehouseName: string;
  unitName: string;
  observedOutwardUnits: number;
  activeHistoryDays: number;
  avgDailyDemand: number;
  availableStock: number;
  reservedStock: number;
  incomingOnOrderQty: number;
  reorderLevel: number;
  minStockLevel: number;
  daysOfCover: number | null;
  recommendedOrderQty: number;
  urgency: 'critical' | 'reorder_now' | 'adequate' | 'no_movement';
  confidenceLevel: 'low_limited_history' | 'moderate' | 'insufficient_history';
  preferredSupplierId?: string | null;
  preferredSupplierName?: string;
}

export interface DemandInventoryForecastReport {
  methodology: AnalyticsMethodologyMeta;
  lookbackStart: string;
  asOfDate: string;
  lookbackDays: number;
  targetCoverDays: number;
  rows: DemandReorderRow[];
}

export type CustomReportDatasetId =
  | 'sales_orders'
  | 'sales_invoices'
  | 'purchase_orders'
  | 'inventory_stock'
  | 'deliveries'
  | 'general_ledger';

export interface CustomReportFieldMeta {
  key: string;
  label: string;
  dataType: 'string' | 'number' | 'date' | 'currency';
}

export interface CustomReportDatasetSpec {
  id: CustomReportDatasetId;
  label: string;
  description: string;
  requiredPermission: string;
  defaultColumns: string[];
  fields: CustomReportFieldMeta[];
  statuses: string[];
}

export interface CustomReportCatalog {
  maxExportRows: number;
  datasets: CustomReportDatasetSpec[];
}

export interface CustomReportRunRequest {
  dataset: CustomReportDatasetId;
  columns: string[];
  dateFrom?: string;
  dateTo?: string;
  status?: string;
  search?: string;
}

export interface CustomReportRunResponse {
  dataset: CustomReportDatasetId;
  datasetLabel: string;
  timezone: string;
  currency: string;
  columns: CustomReportFieldMeta[];
  rows: Array<Record<string, string | number | null>>;
  totalMatchedRows: number;
  truncatedToLimit: boolean;
  generatedAt: string;
}

export interface ExportReportPayload extends CustomReportRunRequest {
  format: 'csv' | 'json';
}

export interface ExportAuditRecord {
  id: string;
  tenantId: string;
  exportNumber: string;
  requestedByUserId: string;
  requestedByName: string;
  dataset: CustomReportDatasetId | string;
  format: 'csv' | 'json';
  filtersSummary: string;
  selectedColumns: string[];
  timezone: string;
  rowCount: number;
  status: 'completed_mock' | 'rejected';
  isMockExport: true;
  createdAt: string;
}

export interface ScheduledReportDefinition {
  id: string;
  tenantId: string;
  scheduleNumber: string;
  name: string;
  dataset: CustomReportDatasetId;
  columns: string[];
  format: 'csv' | 'json';
  frequency: 'daily' | 'weekly' | 'monthly';
  timezone: string;
  recipients: string[];
  enabled: boolean;
  /** Mock scheduler only — production delivery requires Django Celery Beat. */
  isMockSchedule: true;
  lastRunAt?: string;
  createdByName: string;
  createdAt: string;
}

export interface CreateScheduledReportPayload {
  name: string;
  dataset: CustomReportDatasetId;
  columns: string[];
  format: 'csv' | 'json';
  frequency: 'daily' | 'weekly' | 'monthly';
  recipients: string[];
}

export interface BusinessInsightItem {
  id: string;
  tenantId: string;
  category: 'cash_flow' | 'receivables' | 'inventory' | 'supplier' | 'logistics' | 'automation' | 'margin';
  severity: 'high' | 'medium' | 'info';
  title: string;
  summary: string;
  recommendation: string;
  ruleBasis: string;
  supportingMetrics: Array<{ label: string; value: string }>;
  drilldownPath: string;
  /** Strictly deterministic rule output — not produced by a live LLM. */
  isMockRuleInsight: true;
  generatedAt: string;
}
