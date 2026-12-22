import { API_ENDPOINTS } from '@/services/api/endpoints';
import { apiGet, apiPatch } from '@/services/api/httpClient';
import type { PaginatedResponse } from '@/types/api';
import type {
  Employee,
  EmployeeListParams,
  EmployeeStatus,
  UpdateEmployeePayload,
} from '@/types/employee';

export const employeeService = {
  async list(
    tenantId: string,
    params: EmployeeListParams = {},
  ): Promise<PaginatedResponse<Employee>> {
    return apiGet<PaginatedResponse<Employee>>(API_ENDPOINTS.employees.list(tenantId), {
      params,
    });
  },

  async getById(tenantId: string, employeeId: string): Promise<Employee> {
    return apiGet<Employee>(API_ENDPOINTS.employees.detail(tenantId, employeeId));
  },

  async update(
    tenantId: string,
    employeeId: string,
    payload: UpdateEmployeePayload,
  ): Promise<Employee> {
    return apiPatch<Employee, UpdateEmployeePayload>(
      API_ENDPOINTS.employees.update(tenantId, employeeId),
      payload,
    );
  },

  async toggleStatus(
    tenantId: string,
    employeeId: string,
    status: EmployeeStatus,
  ): Promise<Employee> {
    return apiPatch<Employee, { status: EmployeeStatus }>(
      API_ENDPOINTS.employees.toggleStatus(tenantId, employeeId),
      { status },
    );
  },
};
