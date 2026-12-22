export type WarehouseType =
  | 'Main'
  | 'Regional'
  | 'Distribution Centre'
  | 'Retail Store'
  | 'Other';

export type StorageLocationLevel = 'zone' | 'rack' | 'shelf' | 'bin';

export interface StorageLocation {
  id: string;
  tenantId: string;
  warehouseId: string;
  warehouseName?: string;
  parentId: string | null;
  level: StorageLocationLevel;
  name: string;
  code: string;
  capacityNotes?: string;
  status: 'active' | 'inactive';
  fullPath: string;
  createdAt: string;
}

export interface Warehouse {
  id: string;
  tenantId: string;
  name: string;
  code: string;
  type: WarehouseType;
  description?: string;
  status: 'active' | 'inactive';
  contactPerson: string;
  phone: string;
  email: string;
  address: {
    addressLine1: string;
    addressLine2?: string;
    city: string;
    district?: string;
    state: string;
    postalCode: string;
    country: string;
  };
  managerEmployeeId?: string | null;
  managerName?: string;
  assignedEmployeeIds: string[];
  isDefault: boolean;
  storageCapacity?: string;
  notes?: string;
  locationCount: number;
  trackedProductCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface WarehouseListParams {
  search?: string;
  type?: WarehouseType | 'all';
  status?: 'all' | 'active' | 'inactive';
  sortBy?: 'name' | 'locations' | 'recent';
  page?: number;
  pageSize?: number;
}

export interface WarehousePayload {
  name: string;
  code: string;
  type: WarehouseType;
  description?: string;
  status: 'active' | 'inactive';
  contactPerson: string;
  phone: string;
  email: string;
  addressLine1: string;
  addressLine2?: string;
  city: string;
  district?: string;
  state: string;
  postalCode: string;
  country: string;
  managerEmployeeId?: string | null;
  assignedEmployeeIds: string[];
  isDefault: boolean;
  storageCapacity?: string;
  notes?: string;
}

export interface StorageLocationPayload {
  warehouseId: string;
  parentId: string | null;
  level: StorageLocationLevel;
  name: string;
  code: string;
  capacityNotes?: string;
  status: 'active' | 'inactive';
}
