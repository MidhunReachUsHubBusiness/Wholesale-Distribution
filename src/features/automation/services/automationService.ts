import type {
  AutomationExecution,
  AutomationRule,
  CreateAutomationRulePayload,
  DomainEventRecord,
  RunScheduledAutomationPayload,
} from '@/features/automation/types/automation';
import { API_ENDPOINTS } from '@/services/api/endpoints';
import { apiGet, apiPatch, apiPost } from '@/services/api/httpClient';

export const automationService = {
  async getRules(tenantId: string): Promise<AutomationRule[]> {
    return apiGet<AutomationRule[]>(API_ENDPOINTS.automation.rules(tenantId));
  },

  async createRule(
    tenantId: string,
    payload: CreateAutomationRulePayload,
  ): Promise<AutomationRule> {
    return apiPost<AutomationRule, CreateAutomationRulePayload>(
      API_ENDPOINTS.automation.rules(tenantId),
      payload,
    );
  },

  async updateRule(
    tenantId: string,
    ruleId: string,
    payload: Partial<CreateAutomationRulePayload>,
  ): Promise<AutomationRule> {
    return apiPatch<AutomationRule, Partial<CreateAutomationRulePayload>>(
      API_ENDPOINTS.automation.ruleDetail(tenantId, ruleId),
      payload,
    );
  },

  async toggleRule(tenantId: string, ruleId: string): Promise<AutomationRule> {
    return apiPost<AutomationRule>(
      API_ENDPOINTS.automation.ruleAction(tenantId, ruleId, 'toggle'),
      {},
    );
  },

  async getExecutions(
    tenantId: string,
    params?: { status?: string; triggerMode?: string; search?: string },
  ): Promise<AutomationExecution[]> {
    return apiGet<AutomationExecution[]>(API_ENDPOINTS.automation.executions(tenantId), { params });
  },

  async executionAction(
    tenantId: string,
    executionId: string,
    action: 'retry' | 'cancel',
  ): Promise<AutomationExecution> {
    return apiPost<AutomationExecution>(
      API_ENDPOINTS.automation.executionAction(tenantId, executionId, action),
      {},
    );
  },

  async getEvents(tenantId: string): Promise<DomainEventRecord[]> {
    return apiGet<DomainEventRecord[]>(API_ENDPOINTS.automation.events(tenantId));
  },

  async runScheduledRules(
    tenantId: string,
    payload: RunScheduledAutomationPayload = {},
  ): Promise<{ evaluationsRun: number; executionsCreated: number; executions: AutomationExecution[] }> {
    return apiPost(API_ENDPOINTS.automation.runScheduled(tenantId), payload);
  },
};
