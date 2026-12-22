import type { CommunicationChannel } from '@/features/communications/types/communications';

export type AutomationTriggerMode = 'event' | 'scheduled';

export type AutomationTriggerType =
  | 'order.confirmed'
  | 'grn.completed'
  | 'order.dispatched'
  | 'inventory.low_stock'
  | 'delivery.completed'
  | 'delivery.failed'
  | 'schedule.invoice_overdue'
  | 'schedule.customer_inactive'
  | 'schedule.supplier_delivery_delayed'
  | 'schedule.low_inventory_scan';

export type AutomationActionType =
  | 'notify_employee_role'
  | 'notify_customer'
  | 'notify_supplier'
  | 'create_purchase_requisition'
  | 'create_customer_followup'
  | 'update_order_delivery_status';

export interface AutomationRule {
  id: string;
  tenantId: string;
  ruleCode: string;
  name: string;
  description: string;
  triggerMode: AutomationTriggerMode;
  triggerType: AutomationTriggerType;
  enabled: boolean;
  conditions: {
    daysThreshold?: number;
    minOrderValue?: number;
    unsupportedConditionNote?: string;
  };
  actionType: AutomationActionType;
  actionConfig: {
    targetRoleName?: string;
    channel?: CommunicationChannel;
    templateCode?: string;
    simulateFailure?: boolean;
  };
  scheduleConfig?: {
    frequency: 'hourly' | 'daily' | 'weekly';
    cronExpression: string;
    label: string;
  };
  maxRetries: number;
  executionCount: number;
  lastTriggeredAt?: string;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateAutomationRulePayload {
  name: string;
  description: string;
  triggerMode: AutomationTriggerMode;
  triggerType: AutomationTriggerType;
  enabled: boolean;
  daysThreshold?: number;
  minOrderValue?: number;
  actionType: AutomationActionType;
  targetRoleName?: string;
  channel?: CommunicationChannel;
  templateCode?: string;
  maxRetries?: number;
  scheduleFrequency?: 'hourly' | 'daily' | 'weekly';
}

export interface DomainEventRecord {
  id: string;
  eventKey: string;
  tenantId: string;
  eventType: AutomationTriggerType | string;
  entityType: string;
  entityId: string;
  entityNumber?: string;
  actorUserId: string;
  actorName: string;
  correlationId: string;
  causationEventId?: string;
  occurredAt: string;
  /** Redacted operational attributes preserved cleanly for future Phase 6 reporting. */
  payload: Record<string, string | number | boolean | null>;
}

export type AutomationExecutionStatus =
  | 'queued'
  | 'running'
  | 'succeeded'
  | 'failed'
  | 'retrying'
  | 'cancelled';

export interface AutomationExecution {
  id: string;
  tenantId: string;
  executionNumber: string;
  ruleId: string;
  ruleName: string;
  triggerMode: AutomationTriggerMode;
  triggerType: AutomationTriggerType;
  eventId?: string;
  correlationId: string;
  idempotencyKey: string;
  sourceEntityType: string;
  sourceEntityId: string;
  sourceReference?: string;
  status: AutomationExecutionStatus;
  attemptCount: number;
  maxRetries: number;
  nextRetryAt?: string;
  failureReason?: string;
  outcomeSummary?: string;
  generatedActionRefs: string[];
  createdAt: string;
  completedAt?: string;
  cancelledAt?: string;
  cancelledByName?: string;
}

export interface RunScheduledAutomationPayload {
  asOfDate?: string;
  ruleId?: string;
}
