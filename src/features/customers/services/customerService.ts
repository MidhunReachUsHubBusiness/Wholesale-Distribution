import type {
  Customer,
  CustomerGroup,
  CustomerGroupPayload,
  CustomerListParams,
  CustomerPayload,
} from '@/features/customers/types/customer';
import { API_ENDPOINTS } from '@/services/api/endpoints';
import { apiDelete, apiGet, apiPatch, apiPost } from '@/services/api/httpClient';
import type { PaginatedResponse } from '@/types/api';

export const customerService = {
  async getCustomers(
    tenantId: string,
    params: CustomerListParams = {},
  ): Promise<PaginatedResponse<Customer>> {
    return apiGet<PaginatedResponse<Customer>>(API_ENDPOINTS.customers.list(tenantId), { params });
  },

  async getCustomerById(tenantId: string, customerId: string): Promise<Customer> {
    return apiGet<Customer>(API_ENDPOINTS.customers.detail(tenantId, customerId));
  },

  async createCustomer(tenantId: string, payload: CustomerPayload): Promise<Customer> {
    return apiPost<Customer, CustomerPayload>(API_ENDPOINTS.customers.create(tenantId), payload);
  },

  async updateCustomer(
    tenantId: string,
    customerId: string,
    payload: Partial<CustomerPayload>,
  ): Promise<Customer> {
    return apiPatch<Customer, Partial<CustomerPayload>>(
      API_ENDPOINTS.customers.update(tenantId, customerId),
      payload,
    );
  },

  async deleteCustomer(tenantId: string, customerId: string): Promise<void> {
    await apiDelete(API_ENDPOINTS.customers.remove(tenantId, customerId));
  },

  async getCustomerGroups(tenantId: string): Promise<CustomerGroup[]> {
    return apiGet<CustomerGroup[]>(API_ENDPOINTS.customers.groups(tenantId));
  },

  async createCustomerGroup(
    tenantId: string,
    payload: CustomerGroupPayload,
  ): Promise<CustomerGroup> {
    return apiPost<CustomerGroup, CustomerGroupPayload>(
      API_ENDPOINTS.customers.groups(tenantId),
      payload,
    );
  },

  async updateCustomerGroup(
    tenantId: string,
    groupId: string,
    payload: CustomerGroupPayload,
  ): Promise<CustomerGroup> {
    return apiPatch<CustomerGroup, CustomerGroupPayload>(
      API_ENDPOINTS.customers.groupDetail(tenantId, groupId),
      payload,
    );
  },
};
