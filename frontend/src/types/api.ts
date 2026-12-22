export interface ApiResponse<T> {
  data: T;
  message?: string;
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface ApiError {
  code: string;
  message: string;
  status: number;
  fieldErrors?: Record<string, string>;
}

export interface AppNotification {
  id: string;
  tenantId: string | null;
  title: string;
  description: string;
  category:
    | 'system'
    | 'employee'
    | 'role'
    | 'business'
    | 'logistics'
    | 'order'
    | 'payment'
    | 'automation';
  read: boolean;
  createdAt: string;
  actionUrl?: string;
  targetRoleNames?: string[];
  sourceEventType?: string;
  sourceEventId?: string;
}
