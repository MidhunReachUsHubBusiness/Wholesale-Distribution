export type EmployeeStatus = 'active' | 'inactive';

export interface Employee {
  id: string;
  tenantId: string;
  userId: string;
  fullName: string;
  email: string;
  phone: string;
  avatarUrl?: string;
  roleId: string;
  roleName: string;
  department: string;
  branchName?: string;
  status: EmployeeStatus;
  isOwner: boolean;
  dateJoined: string;
}

export interface EmployeeListParams {
  search?: string;
  roleId?: string;
  department?: string;
  status?: EmployeeStatus | 'all';
  page?: number;
  pageSize?: number;
}

export interface UpdateEmployeePayload {
  fullName: string;
  phone: string;
  department: string;
  roleId: string;
  branchName?: string;
}
