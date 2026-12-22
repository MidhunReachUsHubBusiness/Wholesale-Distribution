import { AxiosError, type InternalAxiosRequestConfig } from 'axios';
import type {
  Customer,
  CustomerGroup,
  CustomerGroupPayload,
  CustomerListParams,
  CustomerPayload,
} from '@/features/customers/types/customer';
import type {
  BatchListParams,
  CreateBatchPayload,
  CreateStockAdjustmentPayload,
  CreateStockTransferPayload,
  InventoryBatch,
  InventoryStock,
  InventoryStockView,
  InventorySummaryMetrics,
  LowStockItem,
  PurchaseRequisition,
  StockMovement,
  StockMovementParams,
  StockOverviewParams,
  StockStatus,
  StockTransfer,
  TransferStatus,
} from '@/features/inventory/types/inventory';
import type {
  BrandPayload,
  CategoryPayload,
  CreateProductPayload,
  Product,
  ProductBrand,
  ProductCategory,
  ProductListParams,
  UnitOfMeasurement,
  UnitPayload,
  UpdateProductPayload,
} from '@/features/products/types/product';
import type {
  AssociateSupplierProductPayload,
  Supplier,
  SupplierListParams,
  SupplierPayload,
  SupplierProductLink,
} from '@/features/suppliers/types/supplier';
import type {
  StorageLocation,
  StorageLocationLevel,
  StorageLocationPayload,
  Warehouse,
  WarehouseListParams,
  WarehousePayload,
} from '@/features/warehouses/types/warehouse';
import type { PermissionCode } from '@/lib/permissions';
import type { User } from '@/types/auth';
import { getMockDb, recomputeDerivedCounts } from './mockDb';
import {
  AccountingDomainError,
  assertPeriodAllowsPosting,
  fromMinorUnits,
  getInventoryWacMinor,
  postInventoryAdjustmentJournal,
  postPartyOpeningBalanceJournal,
  resolvePeriodForDate,
  syncPartySubledgerBalances,
  toMinorUnits,
} from './phase4PostingEngine';
import { emitDomainEvent } from './phase5AutomationEngine';
import { nextDocumentNumber } from './referenceNumbers';

export interface Phase2HandlerContext {
  config: InternalAxiosRequestConfig;
  path: string;
  method: string;
  query: URLSearchParams;
  params: Record<string, unknown>;
  parseBody: <T>(data: unknown) => T;
  makeError: (
    config: InternalAxiosRequestConfig,
    status: number,
    code: string,
    message: string,
    fieldErrors?: Record<string, string>,
  ) => AxiosError;
  requireAuthUser: (config: InternalAxiosRequestConfig) => User;
  requireTenantMembership: (
    config: InternalAxiosRequestConfig,
    user: User,
    tenantId: string,
    requiredPermission?: PermissionCode,
  ) => unknown;
}

const VALID_PARENT_LEVEL: Record<StorageLocationLevel, StorageLocationLevel | null> = {
  zone: null,
  rack: 'zone',
  shelf: 'rack',
  bin: 'shelf',
};

function enrichProduct(product: Product): Product {
  const db = getMockDb();
  const stocks = db.inventoryStocks.filter(
    (s) => s.tenantId === product.tenantId && s.productId === product.id,
  );
  const totalAvailable = stocks.reduce((sum, s) => sum + s.availableQuantity, 0);

  let stockAvailability: Product['stockAvailability'] = 'not_tracked';
  if (product.trackInventory) {
    if (totalAvailable <= 0) {
      stockAvailability = 'out_of_stock';
    } else if (totalAvailable <= product.reorderLevel) {
      stockAvailability = 'low_stock';
    } else {
      stockAvailability = 'in_stock';
    }
  }

  return {
    ...product,
    totalAvailableStock: product.trackInventory ? totalAvailable : undefined,
    stockAvailability,
  };
}

function buildStockView(stock: InventoryStock): InventoryStockView | null {
  const db = getMockDb();
  const product = db.products.find((p) => p.id === stock.productId && p.tenantId === stock.tenantId);
  const warehouse = db.warehouses.find(
    (w) => w.id === stock.warehouseId && w.tenantId === stock.tenantId,
  );
  if (!product || !warehouse) return null;

  const variant = stock.variantId
    ? product.variants.find((v) => v.id === stock.variantId)
    : undefined;
  const location = stock.locationId
    ? db.storageLocations.find((l) => l.id === stock.locationId && l.warehouseId === warehouse.id)
    : undefined;
  const unit = db.units.find((u) => u.id === product.primaryUnitId);

  const sellableQuantity = stock.availableQuantity + stock.reservedQuantity;
  const totalQuantity = sellableQuantity + stock.damagedQuantity;
  const unitCostMinor = getInventoryWacMinor(db, stock.tenantId, stock.productId, stock.variantId);
  const unitCost = fromMinorUnits(unitCostMinor);
  const stockValue = fromMinorUnits(sellableQuantity * unitCostMinor);
  const stockStatus: StockStatus =
    stock.availableQuantity <= 0
      ? 'out_of_stock'
      : stock.availableQuantity <= product.reorderLevel
        ? 'low_stock'
        : 'in_stock';

  return {
    ...stock,
    productName: product.name,
    sku: variant?.sku ?? product.sku,
    variantName: variant?.name,
    categoryId: product.categoryId,
    categoryName: product.categoryName,
    warehouseName: warehouse.name,
    locationPath: location?.fullPath,
    unitShortName: unit?.shortName ?? product.primaryUnitName,
    reorderLevel: product.reorderLevel,
    minStockLevel: product.minStockLevel,
    unitCost,
    sellableQuantity,
    totalQuantity,
    valuationMethod: 'WAC',
    valuationNote:
      'Perpetual WAC across Available + Reserved physical units; seed opening balances reflect initial unit cost baseline.',
    stockValue,
    stockStatus,
  };
}

function computeBatchStatus(
  batch: InventoryBatch,
  warningThresholdDays = 30,
): InventoryBatch['status'] {
  if (batch.quantity <= 0) return 'depleted';
  if (!batch.expiryDate) return 'active';
  const now = new Date('2026-12-22T00:00:00.000Z').getTime();
  const exp = new Date(batch.expiryDate).getTime();
  if (Number.isNaN(exp)) return 'active';
  const diffDays = (exp - now) / (1000 * 60 * 60 * 24);
  if (diffDays < 0) return 'expired';
  if (diffDays <= warningThresholdDays) return 'expiring_soon';
  return 'active';
}

function paginate<T>(list: T[], page = 1, pageSize = 8) {
  const safeSize = Math.max(1, pageSize);
  const total = list.length;
  const totalPages = Math.max(1, Math.ceil(total / safeSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * safeSize;
  return {
    items: list.slice(start, start + safeSize),
    total,
    page: safePage,
    pageSize: safeSize,
    totalPages,
  };
}

export function handlePhase2MockRoute(ctx: Phase2HandlerContext): {
  matched: boolean;
  data?: unknown;
} {
  const { config, path, method, query, params, parseBody, makeError, requireAuthUser, requireTenantMembership } =
    ctx;
  const db = getMockDb();

  // ======================== PRODUCTS ========================
  const productsListMatch = path.match(/^\/tenants\/([^/]+)\/products\/$/);
  if (productsListMatch) {
    const tenantId = productsListMatch[1]!;
    const user = requireAuthUser(config);

    if (method === 'GET') {
      requireTenantMembership(config, user, tenantId, 'products.view');
      const filter: ProductListParams = {
        search: (params.search as string | undefined) ?? query.get('search') ?? '',
        categoryId: (params.categoryId as string | undefined) ?? query.get('categoryId') ?? 'all',
        brandId: (params.brandId as string | undefined) ?? query.get('brandId') ?? 'all',
        status:
          ((params.status as ProductListParams['status']) ??
            (query.get('status') as ProductListParams['status'])) ||
          'all',
        stockFilter:
          ((params.stockFilter as ProductListParams['stockFilter']) ??
            (query.get('stockFilter') as ProductListParams['stockFilter'])) ||
          'all',
        sortBy:
          ((params.sortBy as ProductListParams['sortBy']) ??
            (query.get('sortBy') as ProductListParams['sortBy'])) ||
          'recent',
        page: Number(params.page ?? query.get('page') ?? 1),
        pageSize: Number(params.pageSize ?? query.get('pageSize') ?? 8),
      };

      let list = db.products.filter((p) => p.tenantId === tenantId).map(enrichProduct);

      if (filter.search) {
        const q = filter.search.trim().toLowerCase();
        list = list.filter(
          (p) =>
            p.name.toLowerCase().includes(q) ||
            p.sku.toLowerCase().includes(q) ||
            (p.barcode?.toLowerCase().includes(q) ?? false),
        );
      }
      if (filter.categoryId && filter.categoryId !== 'all') {
        list = list.filter(
          (p) => p.categoryId === filter.categoryId || p.subcategoryId === filter.categoryId,
        );
      }
      if (filter.brandId && filter.brandId !== 'all') {
        list = list.filter((p) => p.brandId === filter.brandId);
      }
      if (filter.status && filter.status !== 'all') {
        list = list.filter((p) => p.status === filter.status);
      }
      if (filter.stockFilter && filter.stockFilter !== 'all') {
        list = list.filter((p) => p.stockAvailability === filter.stockFilter);
      }

      if (filter.sortBy === 'name') {
        list.sort((a, b) => a.name.localeCompare(b.name));
      } else if (filter.sortBy === 'price_asc') {
        list.sort((a, b) => a.wholesalePrice - b.wholesalePrice);
      } else if (filter.sortBy === 'price_desc') {
        list.sort((a, b) => b.wholesalePrice - a.wholesalePrice);
      } else {
        list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      }

      return { matched: true, data: paginate(list, filter.page, filter.pageSize) };
    }

    if (method === 'POST') {
      requireTenantMembership(config, user, tenantId, 'products.create');
      const body = parseBody<CreateProductPayload>(config.data);
      const skuUpper = body.sku.trim().toUpperCase();
      const barcodeTrim = body.barcode?.trim() || undefined;

      // Business rule: Unique SKU & Barcode within tenant
      if (db.products.some((p) => p.tenantId === tenantId && p.sku.toUpperCase() === skuUpper)) {
        throw makeError(config, 409, 'DUPLICATE_SKU', `SKU "${skuUpper}" already exists in this business.`, {
          sku: 'SKU must be unique within this business',
        });
      }
      if (
        barcodeTrim &&
        db.products.some((p) => p.tenantId === tenantId && p.barcode === barcodeTrim)
      ) {
        throw makeError(
          config,
          409,
          'DUPLICATE_BARCODE',
          `Barcode "${barcodeTrim}" is already assigned to another product.`,
          { barcode: 'Barcode must be unique within this business' },
        );
      }

      const category = db.categories.find((c) => c.id === body.categoryId && c.tenantId === tenantId);
      const subcat = body.subcategoryId
        ? db.categories.find((c) => c.id === body.subcategoryId && c.tenantId === tenantId)
        : undefined;
      const brand = body.brandId
        ? db.brands.find((b) => b.id === body.brandId && b.tenantId === tenantId)
        : undefined;
      const unit = db.units.find((u) => u.id === body.primaryUnitId && u.tenantId === tenantId);
      const supplier = body.preferredSupplierId
        ? db.suppliers.find((s) => s.id === body.preferredSupplierId && s.tenantId === tenantId)
        : undefined;

      if (!category || !unit) {
        throw makeError(config, 400, 'INVALID_REFERENCE', 'Valid category and primary unit are required.');
      }

      const nowIso = new Date().toISOString();
      const newProduct: Product = {
        id: `prod-${Date.now()}`,
        tenantId,
        name: body.name.trim(),
        sku: skuUpper,
        barcode: barcodeTrim,
        description: body.description.trim(),
        imageUrl: body.imageUrl,
        productType: body.productType,
        status: body.status,
        categoryId: category.id,
        categoryName: category.name,
        subcategoryId: subcat?.id ?? null,
        subcategoryName: subcat?.name,
        brandId: brand?.id ?? null,
        brandName: brand?.name,
        tags: body.tags ?? [],
        primaryUnitId: unit.id,
        primaryUnitName: unit.name,
        unitConversions: body.unitConversions ?? [],
        purchasePrice: Number(body.purchasePrice),
        wholesalePrice: Number(body.wholesalePrice),
        retailPrice: Number(body.retailPrice),
        minSellingPrice: Number(body.minSellingPrice),
        mrp: Number(body.mrp),
        taxType: body.taxType,
        gstRate: body.gstRate,
        hasVariants: Boolean(body.hasVariants && body.variants?.length),
        variants: (body.variants ?? []).map((v, idx) => ({
          ...v,
          id: v.id || `var-${Date.now()}-${idx}`,
          sku: v.sku.trim().toUpperCase(),
        })),
        trackInventory: body.trackInventory,
        trackBatchExpiry: body.trackBatchExpiry,
        minStockLevel: Number(body.minStockLevel),
        reorderLevel: Number(body.reorderLevel),
        preferredSupplierId: supplier?.id ?? null,
        preferredSupplierName: supplier?.name,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      db.products.unshift(newProduct);
      db.productActivities.unshift({
        id: `pa-${Date.now()}`,
        tenantId,
        productId: newProduct.id,
        action: 'Product Created',
        actorName: user.fullName,
        details: `Created ${newProduct.name} (${newProduct.sku}) with ${newProduct.gstRate}% ${newProduct.taxType}.`,
        createdAt: nowIso,
      });

      // Seed opening stock into a valid warehouse if provided
      if (newProduct.trackInventory && body.openingStock && body.openingStock > 0 && body.openingWarehouseId) {
        const wh = db.warehouses.find(
          (w) => w.id === body.openingWarehouseId && w.tenantId === tenantId,
        );
        if (wh) {
          db.inventoryStocks.push({
            id: `stk-${Date.now()}`,
            tenantId,
            productId: newProduct.id,
            variantId: null,
            warehouseId: wh.id,
            locationId: null,
            availableQuantity: Number(body.openingStock),
            reservedQuantity: 0,
            damagedQuantity: 0,
            updatedAt: nowIso,
          });
          db.stockMovements.unshift({
            id: `mov-${Date.now()}`,
            tenantId,
            referenceNumber: `MOV-${Date.now().toString().slice(-6)}`,
            productId: newProduct.id,
            productName: newProduct.name,
            sku: newProduct.sku,
            warehouseId: wh.id,
            warehouseName: wh.name,
            movementType: 'Opening Stock',
            quantityDelta: Number(body.openingStock),
            quantityAfter: Number(body.openingStock),
            performedByName: user.fullName,
            notes: 'Initial opening stock during product creation.',
            createdAt: nowIso,
          });
        }
      }

      recomputeDerivedCounts(db);
      return { matched: true, data: enrichProduct(newProduct) };
    }
  }

  const bulkStatusMatch = path.match(/^\/tenants\/([^/]+)\/products\/bulk-status\/$/);
  if (bulkStatusMatch && method === 'POST') {
    const tenantId = bulkStatusMatch[1]!;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId, 'products.update');
    const body = parseBody<{ productIds: string[]; status: Product['status'] }>(config.data);
    const nowIso = new Date().toISOString();
    let updatedCount = 0;
    for (const p of db.products) {
      if (p.tenantId === tenantId && body.productIds.includes(p.id)) {
        p.status = body.status;
        p.updatedAt = nowIso;
        updatedCount += 1;
      }
    }
    return { matched: true, data: { updatedCount } };
  }

  const productDetailMatch = path.match(/^\/tenants\/([^/]+)\/products\/([^/]+)\/$/);
  if (productDetailMatch) {
    const [, tenantId, productId] = productDetailMatch;
    const user = requireAuthUser(config);
    const product = db.products.find((p) => p.id === productId && p.tenantId === tenantId);
    if (!product) throw makeError(config, 404, 'PRODUCT_NOT_FOUND', 'Product not found.');

    if (method === 'GET') {
      requireTenantMembership(config, user, tenantId!, 'products.view');
      return { matched: true, data: enrichProduct(product) };
    }

    if (method === 'PATCH') {
      requireTenantMembership(config, user, tenantId!, 'products.update');
      const body = parseBody<UpdateProductPayload>(config.data);
      const skuUpper = body.sku.trim().toUpperCase();
      const barcodeTrim = body.barcode?.trim() || undefined;

      if (
        db.products.some(
          (p) => p.tenantId === tenantId && p.id !== productId && p.sku.toUpperCase() === skuUpper,
        )
      ) {
        throw makeError(config, 409, 'DUPLICATE_SKU', `SKU "${skuUpper}" is already in use.`);
      }
      if (
        barcodeTrim &&
        db.products.some(
          (p) => p.tenantId === tenantId && p.id !== productId && p.barcode === barcodeTrim,
        )
      ) {
        throw makeError(config, 409, 'DUPLICATE_BARCODE', `Barcode "${barcodeTrim}" is already in use.`);
      }

      const category = db.categories.find((c) => c.id === body.categoryId && c.tenantId === tenantId);
      const subcat = body.subcategoryId
        ? db.categories.find((c) => c.id === body.subcategoryId && c.tenantId === tenantId)
        : undefined;
      const brand = body.brandId
        ? db.brands.find((b) => b.id === body.brandId && b.tenantId === tenantId)
        : undefined;
      const unit = db.units.find((u) => u.id === body.primaryUnitId && u.tenantId === tenantId);
      const supplier = body.preferredSupplierId
        ? db.suppliers.find((s) => s.id === body.preferredSupplierId && s.tenantId === tenantId)
        : undefined;

      const nowIso = new Date().toISOString();
      Object.assign(product, {
        ...body,
        sku: skuUpper,
        barcode: barcodeTrim,
        categoryName: category?.name ?? product.categoryName,
        subcategoryName: subcat?.name,
        brandName: brand?.name,
        primaryUnitName: unit?.name ?? product.primaryUnitName,
        preferredSupplierName: supplier?.name,
        updatedAt: nowIso,
      });

      db.productActivities.unshift({
        id: `pa-${Date.now()}`,
        tenantId: tenantId!,
        productId: product.id,
        action: 'Product Updated',
        actorName: user.fullName,
        details: `Updated pricing, attributes, or status (${product.status}).`,
        createdAt: nowIso,
      });
      recomputeDerivedCounts(db);
      return { matched: true, data: enrichProduct(product) };
    }

    if (method === 'DELETE') {
      requireTenantMembership(config, user, tenantId!, 'products.delete');
      const hasStock = db.inventoryStocks.some(
        (s) => s.tenantId === tenantId && s.productId === productId && s.availableQuantity > 0,
      );
      if (hasStock) {
        throw makeError(
          config,
          400,
          'PRODUCT_HAS_STOCK',
          'Products with active warehouse stock cannot be deleted. Archive or deactivate instead.',
        );
      }
      db.products = db.products.filter((p) => p.id !== productId);
      db.supplierProducts = db.supplierProducts.filter((sp) => sp.productId !== productId);
      recomputeDerivedCounts(db);
      return { matched: true, data: { success: true } };
    }
  }

  const productSuppliersMatch = path.match(/^\/tenants\/([^/]+)\/products\/([^/]+)\/suppliers\/$/);
  if (productSuppliersMatch && method === 'GET') {
    const [, tenantId, productId] = productSuppliersMatch;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId!, 'products.view');
    return {
      matched: true,
      data: db.supplierProducts.filter((sp) => sp.tenantId === tenantId && sp.productId === productId),
    };
  }

  const productActivityMatch = path.match(/^\/tenants\/([^/]+)\/products\/([^/]+)\/activity\/$/);
  if (productActivityMatch && method === 'GET') {
    const [, tenantId, productId] = productActivityMatch;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId!, 'products.view');
    return {
      matched: true,
      data: db.productActivities
        .filter((a) => a.tenantId === tenantId && a.productId === productId)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    };
  }

  // ---- CATEGORIES ----
  const categoriesListMatch = path.match(/^\/tenants\/([^/]+)\/categories\/$/);
  if (categoriesListMatch) {
    const tenantId = categoriesListMatch[1]!;
    const user = requireAuthUser(config);
    if (method === 'GET') {
      requireTenantMembership(config, user, tenantId, 'products.view');
      recomputeDerivedCounts(db);
      return { matched: true, data: db.categories.filter((c) => c.tenantId === tenantId) };
    }
    if (method === 'POST') {
      requireTenantMembership(config, user, tenantId, 'products.create');
      const body = parseBody<CategoryPayload>(config.data);
      if (
        db.categories.some(
          (c) => c.tenantId === tenantId && c.name.toLowerCase() === body.name.trim().toLowerCase(),
        )
      ) {
        throw makeError(config, 409, 'DUPLICATE_CATEGORY', 'A category with this name already exists.');
      }
      const parent = body.parentId
        ? db.categories.find((c) => c.id === body.parentId && c.tenantId === tenantId)
        : undefined;
      const created: ProductCategory = {
        id: `cat-${Date.now()}`,
        tenantId,
        name: body.name.trim(),
        parentId: parent?.id ?? null,
        parentName: parent?.name,
        description: body.description.trim(),
        imageUrl: body.imageUrl,
        status: body.status,
        productCount: 0,
        createdAt: new Date().toISOString(),
      };
      db.categories.push(created);
      return { matched: true, data: created };
    }
  }

  const categoryDetailMatch = path.match(/^\/tenants\/([^/]+)\/categories\/([^/]+)\/$/);
  if (categoryDetailMatch) {
    const [, tenantId, categoryId] = categoryDetailMatch;
    const user = requireAuthUser(config);
    const cat = db.categories.find((c) => c.id === categoryId && c.tenantId === tenantId);
    if (!cat) throw makeError(config, 404, 'CATEGORY_NOT_FOUND', 'Category not found.');

    if (method === 'PATCH') {
      requireTenantMembership(config, user, tenantId!, 'products.update');
      const body = parseBody<CategoryPayload>(config.data);
      if (body.parentId === categoryId) {
        throw makeError(config, 400, 'INVALID_PARENT', 'A category cannot be its own parent.');
      }
      const parent = body.parentId
        ? db.categories.find((c) => c.id === body.parentId && c.tenantId === tenantId)
        : undefined;
      cat.name = body.name.trim();
      cat.parentId = parent?.id ?? null;
      cat.parentName = parent?.name;
      cat.description = body.description.trim();
      cat.imageUrl = body.imageUrl;
      cat.status = body.status;
      for (const p of db.products) {
        if (p.categoryId === cat.id) p.categoryName = cat.name;
        if (p.subcategoryId === cat.id) p.subcategoryName = cat.name;
      }
      return { matched: true, data: cat };
    }

    if (method === 'DELETE') {
      requireTenantMembership(config, user, tenantId!, 'products.delete');
      const hasChildren = db.categories.some(
        (c) => c.tenantId === tenantId && c.parentId === categoryId,
      );
      if (hasChildren) {
        throw makeError(
          config,
          400,
          'CATEGORY_HAS_SUBCATEGORIES',
          'Remove or reassign child subcategories before deleting this parent category.',
        );
      }
      const usedByProducts = db.products.filter(
        (p) => p.tenantId === tenantId && (p.categoryId === categoryId || p.subcategoryId === categoryId),
      );
      if (usedByProducts.length > 0) {
        throw makeError(
          config,
          400,
          'CATEGORY_IN_USE',
          `Cannot delete "${cat.name}": ${usedByProducts.length} product(s) currently reference this category.`,
        );
      }
      db.categories = db.categories.filter((c) => c.id !== categoryId);
      return { matched: true, data: { success: true } };
    }
  }

  // ---- BRANDS ----
  const brandsListMatch = path.match(/^\/tenants\/([^/]+)\/brands\/$/);
  if (brandsListMatch) {
    const tenantId = brandsListMatch[1]!;
    const user = requireAuthUser(config);
    if (method === 'GET') {
      requireTenantMembership(config, user, tenantId, 'products.view');
      recomputeDerivedCounts(db);
      return { matched: true, data: db.brands.filter((b) => b.tenantId === tenantId) };
    }
    if (method === 'POST') {
      requireTenantMembership(config, user, tenantId, 'products.create');
      const body = parseBody<BrandPayload>(config.data);
      if (
        db.brands.some(
          (b) => b.tenantId === tenantId && b.name.toLowerCase() === body.name.trim().toLowerCase(),
        )
      ) {
        throw makeError(config, 409, 'DUPLICATE_BRAND', 'A brand with this name already exists.');
      }
      const created: ProductBrand = {
        id: `brand-${Date.now()}`,
        tenantId,
        name: body.name.trim(),
        description: body.description.trim(),
        logoUrl: body.logoUrl,
        status: body.status,
        productCount: 0,
        createdAt: new Date().toISOString(),
      };
      db.brands.push(created);
      return { matched: true, data: created };
    }
  }

  const brandDetailMatch = path.match(/^\/tenants\/([^/]+)\/brands\/([^/]+)\/$/);
  if (brandDetailMatch) {
    const [, tenantId, brandId] = brandDetailMatch;
    const user = requireAuthUser(config);
    const brand = db.brands.find((b) => b.id === brandId && b.tenantId === tenantId);
    if (!brand) throw makeError(config, 404, 'BRAND_NOT_FOUND', 'Brand not found.');

    if (method === 'PATCH') {
      requireTenantMembership(config, user, tenantId!, 'products.update');
      const body = parseBody<BrandPayload>(config.data);
      brand.name = body.name.trim();
      brand.description = body.description.trim();
      brand.logoUrl = body.logoUrl;
      brand.status = body.status;
      for (const p of db.products) {
        if (p.brandId === brand.id) p.brandName = brand.name;
      }
      return { matched: true, data: brand };
    }

    if (method === 'DELETE') {
      requireTenantMembership(config, user, tenantId!, 'products.delete');
      const usedCount = db.products.filter(
        (p) => p.tenantId === tenantId && p.brandId === brandId,
      ).length;
      if (usedCount > 0) {
        throw makeError(
          config,
          400,
          'BRAND_IN_USE',
          `Cannot delete "${brand.name}": assigned to ${usedCount} product(s).`,
        );
      }
      db.brands = db.brands.filter((b) => b.id !== brandId);
      return { matched: true, data: { success: true } };
    }
  }

  // ---- UNITS OF MEASUREMENT ----
  const unitsListMatch = path.match(/^\/tenants\/([^/]+)\/units\/$/);
  if (unitsListMatch) {
    const tenantId = unitsListMatch[1]!;
    const user = requireAuthUser(config);
    if (method === 'GET') {
      requireTenantMembership(config, user, tenantId, 'products.view');
      return { matched: true, data: db.units.filter((u) => u.tenantId === tenantId) };
    }
    if (method === 'POST') {
      requireTenantMembership(config, user, tenantId, 'products.create');
      const body = parseBody<UnitPayload>(config.data);
      if (body.conversionFactor <= 0) {
        throw makeError(config, 400, 'INVALID_CONVERSION', 'Conversion factor must be greater than zero.');
      }
      const baseUnit = body.baseUnitId
        ? db.units.find((u) => u.id === body.baseUnitId && u.tenantId === tenantId)
        : undefined;
      const created: UnitOfMeasurement = {
        id: `unit-${Date.now()}`,
        tenantId,
        name: body.name.trim(),
        shortName: body.shortName.trim(),
        baseUnitId: baseUnit?.id ?? null,
        baseUnitName: baseUnit?.name,
        conversionFactor: Number(body.conversionFactor),
        isSystem: false,
        isActive: body.isActive,
        createdAt: new Date().toISOString(),
      };
      db.units.push(created);
      return { matched: true, data: created };
    }
  }

  const unitDetailMatch = path.match(/^\/tenants\/([^/]+)\/units\/([^/]+)\/$/);
  if (unitDetailMatch) {
    const [, tenantId, unitId] = unitDetailMatch;
    const user = requireAuthUser(config);
    const unit = db.units.find((u) => u.id === unitId && u.tenantId === tenantId);
    if (!unit) throw makeError(config, 404, 'UNIT_NOT_FOUND', 'Unit not found.');

    if (method === 'PATCH') {
      requireTenantMembership(config, user, tenantId!, 'products.update');
      const body = parseBody<UnitPayload>(config.data);
      if (body.baseUnitId === unitId) {
        throw makeError(config, 400, 'CIRCULAR_UNIT', 'A unit cannot convert to itself.');
      }
      if (body.conversionFactor <= 0) {
        throw makeError(config, 400, 'INVALID_CONVERSION', 'Conversion factor must be greater than zero.');
      }
      const baseUnit = body.baseUnitId
        ? db.units.find((u) => u.id === body.baseUnitId && u.tenantId === tenantId)
        : undefined;
      unit.name = body.name.trim();
      unit.shortName = body.shortName.trim();
      unit.baseUnitId = baseUnit?.id ?? null;
      unit.baseUnitName = baseUnit?.name;
      unit.conversionFactor = Number(body.conversionFactor);
      unit.isActive = body.isActive;
      return { matched: true, data: unit };
    }
  }

  // ======================== SUPPLIERS ========================
  const suppliersListMatch = path.match(/^\/tenants\/([^/]+)\/suppliers\/$/);
  if (suppliersListMatch) {
    const tenantId = suppliersListMatch[1]!;
    const user = requireAuthUser(config);

    if (method === 'GET') {
      requireTenantMembership(config, user, tenantId, 'suppliers.view');
      syncPartySubledgerBalances(db, tenantId);
      recomputeDerivedCounts(db);
      const filter: SupplierListParams = {
        search: (params.search as string | undefined) ?? query.get('search') ?? '',
        category: (params.category as string | undefined) ?? query.get('category') ?? 'all',
        status:
          ((params.status as SupplierListParams['status']) ??
            (query.get('status') as SupplierListParams['status'])) ||
          'all',
        sortBy:
          ((params.sortBy as SupplierListParams['sortBy']) ??
            (query.get('sortBy') as SupplierListParams['sortBy'])) ||
          'recent',
        page: Number(params.page ?? query.get('page') ?? 1),
        pageSize: Number(params.pageSize ?? query.get('pageSize') ?? 8),
      };

      let list = db.suppliers.filter((s) => s.tenantId === tenantId);
      if (filter.search) {
        const q = filter.search.trim().toLowerCase();
        list = list.filter(
          (s) =>
            s.name.toLowerCase().includes(q) ||
            s.code.toLowerCase().includes(q) ||
            s.contactPerson.toLowerCase().includes(q) ||
            s.email.toLowerCase().includes(q) ||
            (s.tax.gstin?.toLowerCase().includes(q) ?? false),
        );
      }
      if (filter.category && filter.category !== 'all') {
        list = list.filter((s) => s.category === filter.category);
      }
      if (filter.status && filter.status !== 'all') {
        list = list.filter((s) => s.status === filter.status);
      }

      if (filter.sortBy === 'name') {
        list.sort((a, b) => a.name.localeCompare(b.name));
      } else if (filter.sortBy === 'balance_desc') {
        list.sort((a, b) => b.financial.outstandingBalance - a.financial.outstandingBalance);
      } else {
        list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      }

      return { matched: true, data: paginate(list, filter.page, filter.pageSize) };
    }

    if (method === 'POST') {
      requireTenantMembership(config, user, tenantId, 'suppliers.create');
      const body = parseBody<SupplierPayload>(config.data);
      const codeUpper = body.code.trim().toUpperCase();

      if (
        db.suppliers.some((s) => s.tenantId === tenantId && s.code.toUpperCase() === codeUpper)
      ) {
        throw makeError(
          config,
          409,
          'DUPLICATE_SUPPLIER_CODE',
          `Supplier code "${codeUpper}" already exists in this business.`,
          { code: 'Supplier code must be unique' },
        );
      }

      const nowIso = new Date().toISOString();
      const created: Supplier = {
        id: `sup-${Date.now()}`,
        tenantId,
        name: body.name.trim(),
        code: codeUpper,
        contactPerson: body.contactPerson.trim(),
        phone: body.phone.trim(),
        alternatePhone: body.alternatePhone?.trim() || undefined,
        email: body.email.trim(),
        website: body.website?.trim() || undefined,
        address: {
          addressLine1: body.addressLine1.trim(),
          addressLine2: body.addressLine2?.trim() || undefined,
          city: body.city.trim(),
          district: body.district?.trim() || undefined,
          state: body.state.trim(),
          postalCode: body.postalCode.trim(),
          country: body.country.trim(),
        },
        tax: {
          gstin: body.gstin?.trim().toUpperCase() || undefined,
          pan: body.pan?.trim().toUpperCase() || undefined,
          registrationNumber: body.registrationNumber?.trim() || undefined,
          taxRegistrationType: body.taxRegistrationType,
        },
        financial: {
          paymentTerms: body.paymentTerms,
          customPaymentDays: body.customPaymentDays,
          creditLimit: Number(body.creditLimit),
          openingBalance: Number(body.openingBalance),
          outstandingBalance: Number(body.openingBalance),
          bankName: body.bankName?.trim() || undefined,
          accountNumber: body.accountNumber?.trim() || undefined,
          ifscCode: body.ifscCode?.trim().toUpperCase() || undefined,
        },
        category: body.category.trim(),
        notes: body.notes?.trim() || undefined,
        attachments: body.attachments ?? [],
        status: body.status,
        suppliedProductCount: 0,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      db.suppliers.unshift(created);
      if (created.financial.openingBalance > 0) {
        postPartyOpeningBalanceJournal(
          db,
          tenantId,
          {
            partyType: 'supplier',
            partyId: created.id,
            partyCode: created.code,
            partyName: created.name,
            openingBalance: created.financial.openingBalance,
          },
          user.fullName,
        );
      }
      syncPartySubledgerBalances(db, tenantId);
      return { matched: true, data: created };
    }
  }

  const supplierDetailMatch = path.match(/^\/tenants\/([^/]+)\/suppliers\/([^/]+)\/$/);
  if (supplierDetailMatch) {
    const [, tenantId, supplierId] = supplierDetailMatch;
    const user = requireAuthUser(config);
    const supplier = db.suppliers.find((s) => s.id === supplierId && s.tenantId === tenantId);
    if (!supplier) throw makeError(config, 404, 'SUPPLIER_NOT_FOUND', 'Supplier not found.');

    if (method === 'GET') {
      requireTenantMembership(config, user, tenantId!, 'suppliers.view');
      syncPartySubledgerBalances(db, tenantId!);
      recomputeDerivedCounts(db);
      return { matched: true, data: supplier };
    }
    if (method === 'PATCH') {
      requireTenantMembership(config, user, tenantId!, 'suppliers.update');
      const body = parseBody<Partial<SupplierPayload>>(config.data);
      if (body.code) {
        const codeUpper = body.code.trim().toUpperCase();
        if (
          db.suppliers.some(
            (s) => s.tenantId === tenantId && s.id !== supplierId && s.code.toUpperCase() === codeUpper,
          )
        ) {
          throw makeError(
            config,
            409,
            'DUPLICATE_SUPPLIER_CODE',
            `Supplier code "${codeUpper}" already exists.`,
          );
        }
        supplier.code = codeUpper;
      }

      if (body.name !== undefined) supplier.name = body.name.trim();
      if (body.contactPerson !== undefined) supplier.contactPerson = body.contactPerson.trim();
      if (body.phone !== undefined) supplier.phone = body.phone.trim();
      if (body.alternatePhone !== undefined) supplier.alternatePhone = body.alternatePhone?.trim() || undefined;
      if (body.email !== undefined) supplier.email = body.email.trim();
      if (body.website !== undefined) supplier.website = body.website?.trim() || undefined;
      if (body.category !== undefined) supplier.category = body.category.trim();
      if (body.notes !== undefined) supplier.notes = body.notes?.trim() || undefined;
      if (body.attachments !== undefined) supplier.attachments = body.attachments;
      if (body.status !== undefined) supplier.status = body.status;

      if (body.addressLine1 !== undefined) {
        supplier.address = {
          addressLine1: body.addressLine1.trim(),
          addressLine2: body.addressLine2?.trim() || undefined,
          city: body.city?.trim() ?? supplier.address.city,
          district: body.district?.trim() || undefined,
          state: body.state?.trim() ?? supplier.address.state,
          postalCode: body.postalCode?.trim() ?? supplier.address.postalCode,
          country: body.country?.trim() ?? supplier.address.country,
        };
      }

      if (body.taxRegistrationType !== undefined) {
        supplier.tax = {
          gstin: body.gstin?.trim().toUpperCase() || undefined,
          pan: body.pan?.trim().toUpperCase() || undefined,
          registrationNumber: body.registrationNumber?.trim() || undefined,
          taxRegistrationType: body.taxRegistrationType,
        };
      }

      if (body.paymentTerms !== undefined) {
        supplier.financial = {
          ...supplier.financial,
          paymentTerms: body.paymentTerms,
          customPaymentDays: body.customPaymentDays,
          creditLimit: Number(body.creditLimit ?? supplier.financial.creditLimit),
          bankName: body.bankName?.trim() || undefined,
          accountNumber: body.accountNumber?.trim() || undefined,
          ifscCode: body.ifscCode?.trim().toUpperCase() || undefined,
        };
      }

      syncPartySubledgerBalances(db, tenantId!);
      supplier.updatedAt = new Date().toISOString();
      return { matched: true, data: supplier };
    }
    if (method === 'DELETE') {
      requireTenantMembership(config, user, tenantId!, 'suppliers.delete');
      const hasTx =
        db.purchaseOrders.some((p) => p.tenantId === tenantId && p.supplierId === supplierId) ||
        db.purchaseBills.some((b) => b.tenantId === tenantId && b.supplierId === supplierId) ||
        supplier.financial.outstandingBalance !== 0;
      if (hasTx) {
        throw makeError(
          config,
          409,
          'PARTY_HAS_TRANSACTIONS',
          'Suppliers with purchase orders, bills, or non-zero AP balances cannot be deleted.',
        );
      }
      db.suppliers = db.suppliers.filter((s) => s.id !== supplierId);
      db.supplierProducts = db.supplierProducts.filter((sp) => sp.supplierId !== supplierId);
      return { matched: true, data: { success: true } };
    }
  }

  const supplierProductsMatch = path.match(/^\/tenants\/([^/]+)\/suppliers\/([^/]+)\/products\/$/);
  if (supplierProductsMatch) {
    const [, tenantId, supplierId] = supplierProductsMatch;
    const user = requireAuthUser(config);
    const supplier = db.suppliers.find((s) => s.id === supplierId && s.tenantId === tenantId);
    if (!supplier) throw makeError(config, 404, 'SUPPLIER_NOT_FOUND', 'Supplier not found.');

    if (method === 'GET') {
      requireTenantMembership(config, user, tenantId!, 'suppliers.view');
      return {
        matched: true,
        data: db.supplierProducts.filter(
          (sp) => sp.tenantId === tenantId && sp.supplierId === supplierId,
        ),
      };
    }

    if (method === 'POST') {
      requireTenantMembership(config, user, tenantId!, 'suppliers.update');
      const body = parseBody<AssociateSupplierProductPayload>(config.data);
      const product = db.products.find((p) => p.id === body.productId && p.tenantId === tenantId);
      if (!product) {
        throw makeError(config, 404, 'PRODUCT_NOT_FOUND', 'Selected product does not exist in this business.');
      }

      const nowIso = new Date().toISOString();
      if (body.isPreferred) {
        db.supplierProducts
          .filter((sp) => sp.tenantId === tenantId && sp.productId === product.id)
          .forEach((sp) => {
            sp.isPreferred = false;
          });
        product.preferredSupplierId = supplier.id;
        product.preferredSupplierName = supplier.name;
      }

      const existing = db.supplierProducts.find(
        (sp) => sp.tenantId === tenantId && sp.supplierId === supplier.id && sp.productId === product.id,
      );
      if (existing) {
        existing.supplierProductCode = body.supplierProductCode.trim();
        existing.purchasePrice = Number(body.purchasePrice);
        existing.minOrderQuantity = Number(body.minOrderQuantity);
        existing.leadTimeDays = Number(body.leadTimeDays);
        existing.isPreferred = body.isPreferred;
        existing.updatedAt = nowIso;
        recomputeDerivedCounts(db);
        return { matched: true, data: existing };
      }

      const created: SupplierProductLink = {
        id: `spl-${Date.now()}`,
        tenantId: tenantId!,
        supplierId: supplier.id,
        supplierName: supplier.name,
        productId: product.id,
        productName: product.name,
        productSku: product.sku,
        supplierProductCode: body.supplierProductCode.trim(),
        purchasePrice: Number(body.purchasePrice),
        minOrderQuantity: Number(body.minOrderQuantity),
        leadTimeDays: Number(body.leadTimeDays),
        isPreferred: body.isPreferred,
        updatedAt: nowIso,
      };
      db.supplierProducts.push(created);
      recomputeDerivedCounts(db);
      return { matched: true, data: created };
    }
  }

  const removeSupProdMatch = path.match(
    /^\/tenants\/([^/]+)\/suppliers\/([^/]+)\/products\/([^/]+)\/$/,
  );
  if (removeSupProdMatch && method === 'DELETE') {
    const [, tenantId, supplierId, linkId] = removeSupProdMatch;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId!, 'suppliers.update');
    db.supplierProducts = db.supplierProducts.filter(
      (sp) => !(sp.id === linkId && sp.supplierId === supplierId && sp.tenantId === tenantId),
    );
    recomputeDerivedCounts(db);
    return { matched: true, data: { success: true } };
  }

  // ======================== CUSTOMERS & GROUPS ========================
  const customerGroupsMatch = path.match(/^\/tenants\/([^/]+)\/customer-groups\/$/);
  if (customerGroupsMatch) {
    const tenantId = customerGroupsMatch[1]!;
    const user = requireAuthUser(config);
    if (method === 'GET') {
      requireTenantMembership(config, user, tenantId, 'customers.view');
      recomputeDerivedCounts(db);
      return { matched: true, data: db.customerGroups.filter((g) => g.tenantId === tenantId) };
    }
    if (method === 'POST') {
      requireTenantMembership(config, user, tenantId, 'customers.create');
      const body = parseBody<CustomerGroupPayload>(config.data);
      const created: CustomerGroup = {
        id: `cg-${Date.now()}`,
        tenantId,
        name: body.name.trim(),
        description: body.description.trim(),
        defaultPriceLevel: body.defaultPriceLevel,
        defaultDiscountPercent: Number(body.defaultDiscountPercent),
        customerCount: 0,
        status: body.status,
        createdAt: new Date().toISOString(),
      };
      db.customerGroups.push(created);
      return { matched: true, data: created };
    }
  }

  const customerGroupDetailMatch = path.match(/^\/tenants\/([^/]+)\/customer-groups\/([^/]+)\/$/);
  if (customerGroupDetailMatch && method === 'PATCH') {
    const [, tenantId, groupId] = customerGroupDetailMatch;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId!, 'customers.update');
    const grp = db.customerGroups.find((g) => g.id === groupId && g.tenantId === tenantId);
    if (!grp) throw makeError(config, 404, 'GROUP_NOT_FOUND', 'Customer group not found.');
    const body = parseBody<CustomerGroupPayload>(config.data);
    grp.name = body.name.trim();
    grp.description = body.description.trim();
    grp.defaultPriceLevel = body.defaultPriceLevel;
    grp.defaultDiscountPercent = Number(body.defaultDiscountPercent);
    grp.status = body.status;
    for (const c of db.customers) {
      if (c.groupId === grp.id) c.groupName = grp.name;
    }
    return { matched: true, data: grp };
  }

  const customersListMatch = path.match(/^\/tenants\/([^/]+)\/customers\/$/);
  if (customersListMatch) {
    const tenantId = customersListMatch[1]!;
    const user = requireAuthUser(config);

    if (method === 'GET') {
      requireTenantMembership(config, user, tenantId, 'customers.view');
      syncPartySubledgerBalances(db, tenantId);
      const filter: CustomerListParams = {
        search: (params.search as string | undefined) ?? query.get('search') ?? '',
        groupId: (params.groupId as string | undefined) ?? query.get('groupId') ?? 'all',
        customerType:
          ((params.customerType as CustomerListParams['customerType']) ??
            (query.get('customerType') as CustomerListParams['customerType'])) ||
          'all',
        status:
          ((params.status as CustomerListParams['status']) ??
            (query.get('status') as CustomerListParams['status'])) ||
          'all',
        sortBy:
          ((params.sortBy as CustomerListParams['sortBy']) ??
            (query.get('sortBy') as CustomerListParams['sortBy'])) ||
          'recent',
        page: Number(params.page ?? query.get('page') ?? 1),
        pageSize: Number(params.pageSize ?? query.get('pageSize') ?? 8),
      };

      let list = db.customers.filter((c) => c.tenantId === tenantId);
      if (filter.search) {
        const q = filter.search.trim().toLowerCase();
        list = list.filter(
          (c) =>
            c.name.toLowerCase().includes(q) ||
            c.code.toLowerCase().includes(q) ||
            c.contactPerson.toLowerCase().includes(q) ||
            c.email.toLowerCase().includes(q) ||
            c.billingAddress.city.toLowerCase().includes(q) ||
            (c.tax.gstin?.toLowerCase().includes(q) ?? false),
        );
      }
      if (filter.groupId && filter.groupId !== 'all') {
        list = list.filter((c) => c.groupId === filter.groupId);
      }
      if (filter.customerType && filter.customerType !== 'all') {
        list = list.filter((c) => c.customerType === filter.customerType);
      }
      if (filter.status && filter.status !== 'all') {
        list = list.filter((c) => c.status === filter.status);
      }

      if (filter.sortBy === 'name') {
        list.sort((a, b) => a.name.localeCompare(b.name));
      } else if (filter.sortBy === 'balance_desc') {
        list.sort((a, b) => b.financial.outstandingBalance - a.financial.outstandingBalance);
      } else if (filter.sortBy === 'credit_desc') {
        list.sort((a, b) => b.financial.creditLimit - a.financial.creditLimit);
      } else {
        list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      }

      return { matched: true, data: paginate(list, filter.page, filter.pageSize) };
    }

    if (method === 'POST') {
      requireTenantMembership(config, user, tenantId, 'customers.create');
      const body = parseBody<CustomerPayload>(config.data);
      const codeUpper = body.code.trim().toUpperCase();

      if (
        db.customers.some((c) => c.tenantId === tenantId && c.code.toUpperCase() === codeUpper)
      ) {
        throw makeError(
          config,
          409,
          'DUPLICATE_CUSTOMER_CODE',
          `Customer code "${codeUpper}" already exists in this business.`,
          { code: 'Customer code must be unique' },
        );
      }

      const grp = body.groupId
        ? db.customerGroups.find((g) => g.id === body.groupId && g.tenantId === tenantId)
        : undefined;
      const nowIso = new Date().toISOString();
      const created: Customer = {
        id: `cust-${Date.now()}`,
        tenantId,
        name: body.name.trim(),
        code: codeUpper,
        customerType: body.customerType,
        groupId: grp?.id ?? null,
        groupName: grp?.name,
        contactPerson: body.contactPerson.trim(),
        phone: body.phone.trim(),
        alternatePhone: body.alternatePhone?.trim() || undefined,
        email: body.email.trim(),
        billingAddress: body.billingAddress,
        shippingSameAsBilling: body.shippingSameAsBilling,
        shippingAddress: body.shippingSameAsBilling ? body.billingAddress : body.shippingAddress,
        tax: {
          gstin: body.gstin?.trim().toUpperCase() || undefined,
          pan: body.pan?.trim().toUpperCase() || undefined,
          taxRegistrationType: body.taxRegistrationType,
        },
        financial: {
          creditLimit: Number(body.creditLimit),
          paymentTerms: body.paymentTerms,
          customPaymentDays: body.customPaymentDays,
          openingBalance: Number(body.openingBalance),
          outstandingBalance: Number(body.openingBalance),
          preferredPaymentMethod: body.preferredPaymentMethod,
        },
        pricing: {
          defaultPriceLevel: body.defaultPriceLevel,
          discountPercent: Number(body.discountPercent),
          priceRuleNotes: body.priceRuleNotes?.trim() || undefined,
          productDiscounts: body.productDiscounts ?? [],
        },
        status: body.status,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      db.customers.unshift(created);
      if (created.financial.openingBalance > 0) {
        postPartyOpeningBalanceJournal(
          db,
          tenantId,
          {
            partyType: 'customer',
            partyId: created.id,
            partyCode: created.code,
            partyName: created.name,
            openingBalance: created.financial.openingBalance,
          },
          user.fullName,
        );
      }
      syncPartySubledgerBalances(db, tenantId);
      recomputeDerivedCounts(db);
      return { matched: true, data: created };
    }
  }

  const customerDetailMatch = path.match(/^\/tenants\/([^/]+)\/customers\/([^/]+)\/$/);
  if (customerDetailMatch) {
    const [, tenantId, customerId] = customerDetailMatch;
    const user = requireAuthUser(config);
    const customer = db.customers.find((c) => c.id === customerId && c.tenantId === tenantId);
    if (!customer) throw makeError(config, 404, 'CUSTOMER_NOT_FOUND', 'Customer not found.');

    if (method === 'GET') {
      requireTenantMembership(config, user, tenantId!, 'customers.view');
      syncPartySubledgerBalances(db, tenantId!);
      return { matched: true, data: customer };
    }
    if (method === 'PATCH') {
      requireTenantMembership(config, user, tenantId!, 'customers.update');
      const body = parseBody<Partial<CustomerPayload>>(config.data);
      if (body.code) {
        const codeUpper = body.code.trim().toUpperCase();
        if (
          db.customers.some(
            (c) => c.tenantId === tenantId && c.id !== customerId && c.code.toUpperCase() === codeUpper,
          )
        ) {
          throw makeError(
            config,
            409,
            'DUPLICATE_CUSTOMER_CODE',
            `Customer code "${codeUpper}" already exists.`,
          );
        }
        customer.code = codeUpper;
      }

      if (body.name !== undefined) customer.name = body.name.trim();
      if (body.customerType !== undefined) customer.customerType = body.customerType;
      if (body.groupId !== undefined) {
        const grp = body.groupId
          ? db.customerGroups.find((g) => g.id === body.groupId && g.tenantId === tenantId)
          : undefined;
        customer.groupId = grp?.id ?? null;
        customer.groupName = grp?.name;
      }
      if (body.contactPerson !== undefined) customer.contactPerson = body.contactPerson.trim();
      if (body.phone !== undefined) customer.phone = body.phone.trim();
      if (body.alternatePhone !== undefined) customer.alternatePhone = body.alternatePhone?.trim() || undefined;
      if (body.email !== undefined) customer.email = body.email.trim();
      if (body.billingAddress !== undefined) customer.billingAddress = body.billingAddress;
      if (body.shippingSameAsBilling !== undefined) {
        customer.shippingSameAsBilling = body.shippingSameAsBilling;
        customer.shippingAddress = body.shippingSameAsBilling
          ? customer.billingAddress
          : (body.shippingAddress ?? customer.shippingAddress);
      } else if (body.shippingAddress !== undefined) {
        customer.shippingAddress = body.shippingAddress;
      }
      if (body.taxRegistrationType !== undefined) {
        customer.tax = {
          gstin: body.gstin?.trim().toUpperCase() || undefined,
          pan: body.pan?.trim().toUpperCase() || undefined,
          taxRegistrationType: body.taxRegistrationType,
        };
      }
      if (body.creditLimit !== undefined) customer.financial.creditLimit = Number(body.creditLimit);
      if (body.paymentTerms !== undefined) customer.financial.paymentTerms = body.paymentTerms;
      if (body.preferredPaymentMethod !== undefined)
        customer.financial.preferredPaymentMethod = body.preferredPaymentMethod;
      if (body.defaultPriceLevel !== undefined)
        customer.pricing.defaultPriceLevel = body.defaultPriceLevel;
      if (body.discountPercent !== undefined)
        customer.pricing.discountPercent = Number(body.discountPercent);
      if (body.priceRuleNotes !== undefined)
        customer.pricing.priceRuleNotes = body.priceRuleNotes;
      if (body.productDiscounts !== undefined)
        customer.pricing.productDiscounts = body.productDiscounts;
      if (body.status !== undefined) customer.status = body.status;

      customer.updatedAt = new Date().toISOString();
      syncPartySubledgerBalances(db, tenantId!);
      recomputeDerivedCounts(db);
      return { matched: true, data: customer };
    }
    if (method === 'DELETE') {
      requireTenantMembership(config, user, tenantId!, 'customers.delete');
      const hasTx =
        db.salesOrders.some((o) => o.tenantId === tenantId && o.customerId === customerId) ||
        db.salesInvoices.some((i) => i.tenantId === tenantId && i.customerId === customerId) ||
        customer.financial.outstandingBalance !== 0;
      if (hasTx) {
        throw makeError(
          config,
          409,
          'PARTY_HAS_TRANSACTIONS',
          'Customers with sales orders, invoices, or non-zero AR balances cannot be deleted.',
        );
      }
      db.customers = db.customers.filter((c) => c.id !== customerId);
      recomputeDerivedCounts(db);
      return { matched: true, data: { success: true } };
    }
  }

  // ======================== WAREHOUSES & LOCATIONS ========================
  const warehousesListMatch = path.match(/^\/tenants\/([^/]+)\/warehouses\/$/);
  if (warehousesListMatch) {
    const tenantId = warehousesListMatch[1]!;
    const user = requireAuthUser(config);

    if (method === 'GET') {
      requireTenantMembership(config, user, tenantId, 'warehouses.view');
      recomputeDerivedCounts(db);
      const filter: WarehouseListParams = {
        search: (params.search as string | undefined) ?? query.get('search') ?? '',
        type:
          ((params.type as WarehouseListParams['type']) ??
            (query.get('type') as WarehouseListParams['type'])) ||
          'all',
        status:
          ((params.status as WarehouseListParams['status']) ??
            (query.get('status') as WarehouseListParams['status'])) ||
          'all',
        sortBy:
          ((params.sortBy as WarehouseListParams['sortBy']) ??
            (query.get('sortBy') as WarehouseListParams['sortBy'])) ||
          'recent',
        page: Number(params.page ?? query.get('page') ?? 1),
        pageSize: Number(params.pageSize ?? query.get('pageSize') ?? 8),
      };

      let list = db.warehouses.filter((w) => w.tenantId === tenantId);
      if (filter.search) {
        const q = filter.search.trim().toLowerCase();
        list = list.filter(
          (w) =>
            w.name.toLowerCase().includes(q) ||
            w.code.toLowerCase().includes(q) ||
            w.address.city.toLowerCase().includes(q) ||
            (w.managerName?.toLowerCase().includes(q) ?? false),
        );
      }
      if (filter.type && filter.type !== 'all') {
        list = list.filter((w) => w.type === filter.type);
      }
      if (filter.status && filter.status !== 'all') {
        list = list.filter((w) => w.status === filter.status);
      }
      if (filter.sortBy === 'name') {
        list.sort((a, b) => a.name.localeCompare(b.name));
      } else if (filter.sortBy === 'locations') {
        list.sort((a, b) => b.locationCount - a.locationCount);
      } else {
        list.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      }

      return { matched: true, data: paginate(list, filter.page, filter.pageSize) };
    }

    if (method === 'POST') {
      requireTenantMembership(config, user, tenantId, 'warehouses.create');
      const body = parseBody<WarehousePayload>(config.data);
      const codeUpper = body.code.trim().toUpperCase();

      if (
        db.warehouses.some((w) => w.tenantId === tenantId && w.code.toUpperCase() === codeUpper)
      ) {
        throw makeError(
          config,
          409,
          'DUPLICATE_WAREHOUSE_CODE',
          `Warehouse code "${codeUpper}" already exists in this business.`,
          { code: 'Warehouse code must be unique' },
        );
      }

      if (body.isDefault) {
        db.warehouses
          .filter((w) => w.tenantId === tenantId)
          .forEach((w) => {
            w.isDefault = false;
          });
      }

      const manager = body.managerEmployeeId
        ? db.employees.find((e) => e.id === body.managerEmployeeId && e.tenantId === tenantId)
        : undefined;
      const nowIso = new Date().toISOString();

      const created: Warehouse = {
        id: `wh-${Date.now()}`,
        tenantId,
        name: body.name.trim(),
        code: codeUpper,
        type: body.type,
        description: body.description?.trim() || undefined,
        status: body.status,
        contactPerson: body.contactPerson.trim(),
        phone: body.phone.trim(),
        email: body.email.trim(),
        address: {
          addressLine1: body.addressLine1.trim(),
          addressLine2: body.addressLine2?.trim() || undefined,
          city: body.city.trim(),
          district: body.district?.trim() || undefined,
          state: body.state.trim(),
          postalCode: body.postalCode.trim(),
          country: body.country.trim(),
        },
        managerEmployeeId: manager?.id ?? null,
        managerName: manager?.fullName ?? body.contactPerson.trim(),
        assignedEmployeeIds: body.assignedEmployeeIds ?? [],
        isDefault: body.isDefault,
        storageCapacity: body.storageCapacity?.trim() || undefined,
        notes: body.notes?.trim() || undefined,
        locationCount: 0,
        trackedProductCount: 0,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      db.warehouses.unshift(created);
      return { matched: true, data: created };
    }
  }

  const warehouseDetailMatch = path.match(/^\/tenants\/([^/]+)\/warehouses\/([^/]+)\/$/);
  if (warehouseDetailMatch) {
    const [, tenantId, warehouseId] = warehouseDetailMatch;
    const user = requireAuthUser(config);
    const wh = db.warehouses.find((w) => w.id === warehouseId && w.tenantId === tenantId);
    if (!wh) throw makeError(config, 404, 'WAREHOUSE_NOT_FOUND', 'Warehouse not found.');

    if (method === 'GET') {
      requireTenantMembership(config, user, tenantId!, 'warehouses.view');
      recomputeDerivedCounts(db);
      return { matched: true, data: wh };
    }

    if (method === 'PATCH') {
      requireTenantMembership(config, user, tenantId!, 'warehouses.update');
      const body = parseBody<Partial<WarehousePayload>>(config.data);
      if (body.code) {
        const codeUpper = body.code.trim().toUpperCase();
        if (
          db.warehouses.some(
            (w) => w.tenantId === tenantId && w.id !== warehouseId && w.code.toUpperCase() === codeUpper,
          )
        ) {
          throw makeError(
            config,
            409,
            'DUPLICATE_WAREHOUSE_CODE',
            `Warehouse code "${codeUpper}" already exists.`,
          );
        }
        wh.code = codeUpper;
      }
      if (body.isDefault) {
        db.warehouses
          .filter((w) => w.tenantId === tenantId)
          .forEach((w) => {
            w.isDefault = w.id === wh.id;
          });
      }
      if (body.name !== undefined) wh.name = body.name.trim();
      if (body.type !== undefined) wh.type = body.type;
      if (body.description !== undefined) wh.description = body.description?.trim() || undefined;
      if (body.status !== undefined) wh.status = body.status;
      if (body.contactPerson !== undefined) wh.contactPerson = body.contactPerson.trim();
      if (body.phone !== undefined) wh.phone = body.phone.trim();
      if (body.email !== undefined) wh.email = body.email.trim();
      if (body.addressLine1 !== undefined) {
        wh.address = {
          addressLine1: body.addressLine1.trim(),
          addressLine2: body.addressLine2?.trim() || undefined,
          city: body.city?.trim() ?? wh.address.city,
          district: body.district?.trim() || undefined,
          state: body.state?.trim() ?? wh.address.state,
          postalCode: body.postalCode?.trim() ?? wh.address.postalCode,
          country: body.country?.trim() ?? wh.address.country,
        };
      }
      if (body.managerEmployeeId !== undefined) {
        const mgr = body.managerEmployeeId
          ? db.employees.find((e) => e.id === body.managerEmployeeId && e.tenantId === tenantId)
          : undefined;
        wh.managerEmployeeId = mgr?.id ?? null;
        wh.managerName = mgr?.fullName ?? wh.contactPerson;
      }
      if (body.assignedEmployeeIds !== undefined) wh.assignedEmployeeIds = body.assignedEmployeeIds;
      if (body.storageCapacity !== undefined) wh.storageCapacity = body.storageCapacity;
      if (body.notes !== undefined) wh.notes = body.notes;
      wh.updatedAt = new Date().toISOString();
      recomputeDerivedCounts(db);
      return { matched: true, data: wh };
    }

    if (method === 'DELETE') {
      requireTenantMembership(config, user, tenantId!, 'warehouses.delete');
      if (wh.isDefault) {
        throw makeError(
          config,
          400,
          'DEFAULT_WAREHOUSE_PROTECTED',
          'Set another warehouse as default before removing this warehouse.',
        );
      }
      const hasStock = db.inventoryStocks.some(
        (s) => s.tenantId === tenantId && s.warehouseId === warehouseId && s.availableQuantity > 0,
      );
      if (hasStock) {
        throw makeError(
          config,
          400,
          'WAREHOUSE_HAS_STOCK',
          'Transfer out active stock before deleting this warehouse.',
        );
      }
      db.warehouses = db.warehouses.filter((w) => w.id !== warehouseId);
      db.storageLocations = db.storageLocations.filter((l) => l.warehouseId !== warehouseId);
      return { matched: true, data: { success: true } };
    }
  }

  // Storage Locations
  const storageLocationsMatch = path.match(/^\/tenants\/([^/]+)\/storage-locations\/$/);
  if (storageLocationsMatch) {
    const tenantId = storageLocationsMatch[1]!;
    const user = requireAuthUser(config);
    if (method === 'GET') {
      requireTenantMembership(config, user, tenantId, 'warehouses.view');
      const warehouseId = (params.warehouseId as string | undefined) ?? query.get('warehouseId');
      const search = ((params.search as string | undefined) ?? query.get('search') ?? '').trim().toLowerCase();
      let list = db.storageLocations.filter((l) => l.tenantId === tenantId);
      if (warehouseId && warehouseId !== 'all') {
        list = list.filter((l) => l.warehouseId === warehouseId);
      }
      if (search) {
        list = list.filter(
          (l) =>
            l.name.toLowerCase().includes(search) ||
            l.code.toLowerCase().includes(search) ||
            l.fullPath.toLowerCase().includes(search),
        );
      }
      return { matched: true, data: list };
    }

    if (method === 'POST') {
      requireTenantMembership(config, user, tenantId, 'warehouses.manage_locations');
      const body = parseBody<StorageLocationPayload>(config.data);
      const warehouse = db.warehouses.find(
        (w) => w.id === body.warehouseId && w.tenantId === tenantId,
      );
      if (!warehouse) {
        throw makeError(config, 404, 'WAREHOUSE_NOT_FOUND', 'Target warehouse does not exist.');
      }

      const expectedParentLevel = VALID_PARENT_LEVEL[body.level];
      let parentLoc: StorageLocation | undefined;
      if (expectedParentLevel) {
        parentLoc = db.storageLocations.find(
          (l) =>
            l.id === body.parentId &&
            l.warehouseId === warehouse.id &&
            l.tenantId === tenantId,
        );
        if (!parentLoc || parentLoc.level !== expectedParentLevel) {
          throw makeError(
            config,
            400,
            'INVALID_LOCATION_HIERARCHY',
            `A ${body.level} must belong to a ${expectedParentLevel} inside the same warehouse.`,
          );
        }
      } else if (body.parentId) {
        throw makeError(config, 400, 'INVALID_LOCATION_HIERARCHY', 'Zones sit at the root of a warehouse.');
      }

      const codeUpper = body.code.trim().toUpperCase();
      const duplicateCode = db.storageLocations.some(
        (l) =>
          l.tenantId === tenantId &&
          l.warehouseId === warehouse.id &&
          l.code.toUpperCase() === codeUpper,
      );
      if (duplicateCode) {
        throw makeError(
          config,
          409,
          'DUPLICATE_LOCATION_CODE',
          `Location code "${codeUpper}" already exists in ${warehouse.name}.`,
        );
      }

      const fullPath = parentLoc ? `${parentLoc.fullPath} > ${body.name.trim()}` : body.name.trim();
      const created: StorageLocation = {
        id: `loc-${Date.now()}`,
        tenantId,
        warehouseId: warehouse.id,
        warehouseName: warehouse.name,
        parentId: parentLoc?.id ?? null,
        level: body.level,
        name: body.name.trim(),
        code: codeUpper,
        capacityNotes: body.capacityNotes?.trim() || undefined,
        status: body.status,
        fullPath,
        createdAt: new Date().toISOString(),
      };
      db.storageLocations.push(created);
      recomputeDerivedCounts(db);
      return { matched: true, data: created };
    }
  }

  const storageLocationDetailMatch = path.match(/^\/tenants\/([^/]+)\/storage-locations\/([^/]+)\/$/);
  if (storageLocationDetailMatch && method === 'PATCH') {
    const [, tenantId, locId] = storageLocationDetailMatch;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId!, 'warehouses.manage_locations');
    const loc = db.storageLocations.find((l) => l.id === locId && l.tenantId === tenantId);
    if (!loc) throw makeError(config, 404, 'LOCATION_NOT_FOUND', 'Storage location not found.');
    const body = parseBody<Partial<StorageLocationPayload>>(config.data);
    if (body.name !== undefined) {
      loc.name = body.name.trim();
      const parent = loc.parentId
        ? db.storageLocations.find((l) => l.id === loc.parentId)
        : undefined;
      loc.fullPath = parent ? `${parent.fullPath} > ${loc.name}` : loc.name;
    }
    if (body.capacityNotes !== undefined) loc.capacityNotes = body.capacityNotes;
    if (body.status !== undefined) loc.status = body.status;
    return { matched: true, data: loc };
  }

  // ======================== INVENTORY ========================
  const invOverviewMatch = path.match(/^\/tenants\/([^/]+)\/inventory\/$/);
  if (invOverviewMatch && method === 'GET') {
    const tenantId = invOverviewMatch[1]!;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId, 'inventory.view');

    const filter: StockOverviewParams = {
      search: (params.search as string | undefined) ?? query.get('search') ?? '',
      productId: (params.productId as string | undefined) ?? query.get('productId') ?? 'all',
      warehouseId: (params.warehouseId as string | undefined) ?? query.get('warehouseId') ?? 'all',
      categoryId: (params.categoryId as string | undefined) ?? query.get('categoryId') ?? 'all',
      stockStatus:
        ((params.stockStatus as StockOverviewParams['stockStatus']) ??
          (query.get('stockStatus') as StockOverviewParams['stockStatus'])) ||
        'all',
      sortBy:
        ((params.sortBy as StockOverviewParams['sortBy']) ??
          (query.get('sortBy') as StockOverviewParams['sortBy'])) ||
        'product',
      page: Number(params.page ?? query.get('page') ?? 1),
      pageSize: Number(params.pageSize ?? query.get('pageSize') ?? 8),
    };

    const allViews = db.inventoryStocks
      .filter((s) => s.tenantId === tenantId)
      .map(buildStockView)
      .filter((v): v is InventoryStockView => Boolean(v));

    const trackedProducts = new Set(allViews.map((v) => v.productId));
    const expiringCount = db.inventoryBatches.filter(
      (b) => b.tenantId === tenantId && computeBatchStatus(b) === 'expiring_soon',
    ).length;

    const metrics: InventorySummaryMetrics = {
      totalTrackedProducts: trackedProducts.size,
      totalStockQuantity: allViews.reduce((acc, v) => acc + v.totalQuantity, 0),
      totalInventoryValue: fromMinorUnits(
        allViews.reduce((acc, v) => acc + toMinorUnits(v.stockValue), 0),
      ),
      valuationMethod: 'WAC',
      valuationLimitationNote:
        'Valued using perpetual Weighted Average Cost across physical sellable units (Available + Reserved); initial pre-go-live stock uses baseline unit purchase price.',
      lowStockCount: allViews.filter((v) => v.stockStatus === 'low_stock').length,
      outOfStockCount: allViews.filter((v) => v.stockStatus === 'out_of_stock').length,
      expiringBatchesCount: expiringCount,
    };

    let filtered = [...allViews];
    if (filter.search) {
      const q = filter.search.trim().toLowerCase();
      filtered = filtered.filter(
        (v) =>
          v.productName.toLowerCase().includes(q) ||
          v.sku.toLowerCase().includes(q) ||
          v.warehouseName.toLowerCase().includes(q),
      );
    }
    if (filter.productId && filter.productId !== 'all') {
      filtered = filtered.filter((v) => v.productId === filter.productId);
    }
    if (filter.warehouseId && filter.warehouseId !== 'all') {
      filtered = filtered.filter((v) => v.warehouseId === filter.warehouseId);
    }
    if (filter.categoryId && filter.categoryId !== 'all') {
      filtered = filtered.filter((v) => v.categoryId === filter.categoryId);
    }
    if (filter.stockStatus && filter.stockStatus !== 'all') {
      filtered = filtered.filter((v) => v.stockStatus === filter.stockStatus);
    }

    if (filter.sortBy === 'qty_asc') {
      filtered.sort((a, b) => a.availableQuantity - b.availableQuantity);
    } else if (filter.sortBy === 'qty_desc') {
      filtered.sort((a, b) => b.availableQuantity - a.availableQuantity);
    } else if (filter.sortBy === 'updated') {
      filtered.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    } else {
      filtered.sort((a, b) => a.productName.localeCompare(b.productName));
    }

    return {
      matched: true,
      data: {
        metrics,
        ...paginate(filtered, filter.page, filter.pageSize),
      },
    };
  }

  const invByProductMatch = path.match(/^\/tenants\/([^/]+)\/inventory\/products\/([^/]+)\/$/);
  if (invByProductMatch && method === 'GET') {
    const [, tenantId, productId] = invByProductMatch;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId!, 'products.view');
    const views = db.inventoryStocks
      .filter((s) => s.tenantId === tenantId && s.productId === productId)
      .map(buildStockView)
      .filter((v): v is InventoryStockView => Boolean(v));
    return { matched: true, data: views };
  }

  const invByWarehouseMatch = path.match(/^\/tenants\/([^/]+)\/inventory\/warehouses\/([^/]+)\/$/);
  if (invByWarehouseMatch && method === 'GET') {
    const [, tenantId, warehouseId] = invByWarehouseMatch;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId!, 'warehouses.view');
    const views = db.inventoryStocks
      .filter((s) => s.tenantId === tenantId && s.warehouseId === warehouseId)
      .map(buildStockView)
      .filter((v): v is InventoryStockView => Boolean(v));
    return { matched: true, data: views };
  }

  const movementsMatch = path.match(/^\/tenants\/([^/]+)\/inventory\/movements\/$/);
  if (movementsMatch && method === 'GET') {
    const tenantId = movementsMatch[1]!;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId, 'inventory.view_movements');

    const filter: StockMovementParams = {
      search: (params.search as string | undefined) ?? query.get('search') ?? '',
      productId: (params.productId as string | undefined) ?? query.get('productId') ?? 'all',
      warehouseId: (params.warehouseId as string | undefined) ?? query.get('warehouseId') ?? 'all',
      movementType:
        ((params.movementType as StockMovementParams['movementType']) ??
          (query.get('movementType') as StockMovementParams['movementType'])) ||
        'all',
      dateFrom: (params.dateFrom as string | undefined) ?? query.get('dateFrom') ?? '',
      dateTo: (params.dateTo as string | undefined) ?? query.get('dateTo') ?? '',
      page: Number(params.page ?? query.get('page') ?? 1),
      pageSize: Number(params.pageSize ?? query.get('pageSize') ?? 8),
    };

    let list = db.stockMovements
      .filter((m) => m.tenantId === tenantId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    if (filter.search) {
      const q = filter.search.trim().toLowerCase();
      list = list.filter(
        (m) =>
          m.referenceNumber.toLowerCase().includes(q) ||
          m.productName.toLowerCase().includes(q) ||
          m.sku.toLowerCase().includes(q) ||
          m.performedByName.toLowerCase().includes(q),
      );
    }
    if (filter.productId && filter.productId !== 'all') {
      list = list.filter((m) => m.productId === filter.productId);
    }
    if (filter.warehouseId && filter.warehouseId !== 'all') {
      list = list.filter((m) => m.warehouseId === filter.warehouseId);
    }
    if (filter.movementType && filter.movementType !== 'all') {
      list = list.filter((m) => m.movementType === filter.movementType);
    }
    if (filter.dateFrom) {
      list = list.filter((m) => m.createdAt.slice(0, 10) >= filter.dateFrom!);
    }
    if (filter.dateTo) {
      list = list.filter((m) => m.createdAt.slice(0, 10) <= filter.dateTo!);
    }

    return { matched: true, data: paginate(list, filter.page, filter.pageSize) };
  }

  // Stock Adjustments
  const adjustmentsMatch = path.match(/^\/tenants\/([^/]+)\/inventory\/adjustments\/$/);
  if (adjustmentsMatch && method === 'POST') {
    const tenantId = adjustmentsMatch[1]!;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId, 'inventory.adjust');

    const body = parseBody<CreateStockAdjustmentPayload>(config.data);
    const product = db.products.find((p) => p.id === body.productId && p.tenantId === tenantId);
    const warehouse = db.warehouses.find(
      (w) => w.id === body.warehouseId && w.tenantId === tenantId,
    );
    if (!product || !warehouse) {
      throw makeError(config, 404, 'INVALID_REFERENCE', 'Valid product and warehouse are required.');
    }
    if (product.status !== 'active') {
      throw makeError(
        config,
        400,
        'INACTIVE_PRODUCT',
        'Inactive or archived products cannot be adjusted in inventory.',
      );
    }
    if (body.countedPhysicalQuantity < 0) {
      throw makeError(config, 400, 'NEGATIVE_STOCK_DISALLOWED', 'Stock quantity cannot be negative.');
    }
    if (body.locationId) {
      const loc = db.storageLocations.find(
        (l) => l.id === body.locationId && l.warehouseId === warehouse.id && l.tenantId === tenantId,
      );
      if (!loc) {
        throw makeError(
          config,
          400,
          'INVALID_LOCATION',
          'Selected storage location does not belong to the chosen warehouse.',
        );
      }
    }

    const nowIso = new Date().toISOString();
    try {
      assertPeriodAllowsPosting(resolvePeriodForDate(db, tenantId, nowIso.slice(0, 10)));
    } catch (err) {
      if (err instanceof AccountingDomainError) {
        throw makeError(config, err.status, err.code, err.message, err.fieldErrors);
      }
      throw err;
    }
    const variant = body.variantId
      ? product.variants.find((v) => v.id === body.variantId)
      : undefined;

    let stockRecord = db.inventoryStocks.find(
      (s) =>
        s.tenantId === tenantId &&
        s.productId === product.id &&
        s.warehouseId === warehouse.id &&
        (s.variantId ?? null) === (body.variantId ?? null),
    );

    const previousAvailable = stockRecord?.availableQuantity ?? 0;
    const delta = Number(body.countedPhysicalQuantity) - previousAvailable;

    if (!stockRecord) {
      stockRecord = {
        id: `stk-${Date.now()}`,
        tenantId,
        productId: product.id,
        variantId: body.variantId ?? null,
        warehouseId: warehouse.id,
        locationId: body.locationId ?? null,
        availableQuantity: Number(body.countedPhysicalQuantity),
        reservedQuantity: 0,
        damagedQuantity: Math.max(0, Number(body.damagedDelta ?? 0)),
        updatedAt: nowIso,
      };
      db.inventoryStocks.push(stockRecord);
    } else {
      stockRecord.availableQuantity = Number(body.countedPhysicalQuantity);
      if (body.damagedDelta) {
        stockRecord.damagedQuantity = Math.max(
          0,
          stockRecord.damagedQuantity + Number(body.damagedDelta),
        );
      }
      if (body.locationId !== undefined) stockRecord.locationId = body.locationId;
      stockRecord.updatedAt = nowIso;
    }

    const location = stockRecord.locationId
      ? db.storageLocations.find((l) => l.id === stockRecord.locationId)
      : undefined;

    const movement: StockMovement = {
      id: `mov-${Date.now()}`,
      tenantId,
      referenceNumber: `ADJ-${Date.now().toString().slice(-6)}`,
      productId: product.id,
      productName: product.name,
      sku: variant?.sku ?? product.sku,
      variantId: variant?.id ?? null,
      variantName: variant?.name,
      warehouseId: warehouse.id,
      warehouseName: warehouse.name,
      locationId: location?.id ?? null,
      locationPath: location?.fullPath,
      movementType: body.reason === 'Damaged goods' ? 'Damage' : 'Adjustment',
      quantityDelta: delta,
      quantityAfter:
        stockRecord.availableQuantity + stockRecord.reservedQuantity + stockRecord.damagedQuantity,
      performedByName: user.fullName,
      notes: `${body.reason}${body.notes ? ` — ${body.notes}` : ''}`,
      createdAt: nowIso,
    };

    db.stockMovements.unshift(movement);
    postInventoryAdjustmentJournal(
      db,
      tenantId,
      {
        movementId: movement.id,
        referenceNumber: movement.referenceNumber,
        productId: product.id,
        variantId: variant?.id ?? null,
        productName: product.name,
        warehouseName: warehouse.name,
        quantityDelta: delta,
        damagedDelta: Number(body.damagedDelta ?? 0),
        adjustmentDate: nowIso.slice(0, 10),
        reason: body.reason,
      },
      user.fullName,
    );
    recomputeDerivedCounts(db);

    const whAvail = db.inventoryStocks
      .filter((s) => s.tenantId === tenantId && s.productId === product.id && s.warehouseId === warehouse.id)
      .reduce((acc, s) => acc + s.availableQuantity, 0);
    if (product.trackInventory && product.reorderLevel > 0 && whAvail <= product.reorderLevel) {
      emitDomainEvent(db, {
        tenantId,
        eventType: 'inventory.low_stock',
        entityType: 'inventory_stock',
        entityId: `${product.id}::${warehouse.id}`,
        entityNumber: product.sku,
        actorUserId: user.id,
        actorName: user.fullName,
        dedupeKey: nowIso.slice(0, 10),
        payload: {
          productId: product.id,
          warehouseId: warehouse.id,
          warehouseName: warehouse.name,
          availableQuantity: whAvail,
          reorderLevel: product.reorderLevel,
        },
        nowIso,
      });
    }

    return {
      matched: true,
      data: {
        stock: buildStockView(stockRecord),
        movement,
      },
    };
  }

  // Stock Transfers
  const transfersMatch = path.match(/^\/tenants\/([^/]+)\/inventory\/transfers\/$/);
  if (transfersMatch) {
    const tenantId = transfersMatch[1]!;
    const user = requireAuthUser(config);
    if (method === 'GET') {
      requireTenantMembership(config, user, tenantId, 'inventory.view');
      return {
        matched: true,
        data: db.stockTransfers
          .filter((t) => t.tenantId === tenantId)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      };
    }

    if (method === 'POST') {
      requireTenantMembership(config, user, tenantId, 'inventory.transfer');
      const body = parseBody<CreateStockTransferPayload>(config.data);

      if (body.sourceWarehouseId === body.destinationWarehouseId) {
        throw makeError(
          config,
          400,
          'SAME_WAREHOUSE_TRANSFER',
          'Source and destination warehouses must be different.',
        );
      }

      const product = db.products.find((p) => p.id === body.productId && p.tenantId === tenantId);
      const srcWh = db.warehouses.find(
        (w) => w.id === body.sourceWarehouseId && w.tenantId === tenantId,
      );
      const dstWh = db.warehouses.find(
        (w) => w.id === body.destinationWarehouseId && w.tenantId === tenantId,
      );
      if (!product || !srcWh || !dstWh) {
        throw makeError(
          config,
          404,
          'INVALID_TRANSFER_REFERENCE',
          'Valid product, source warehouse, and destination warehouse are required.',
        );
      }
      if (product.status !== 'active') {
        throw makeError(
          config,
          400,
          'INACTIVE_PRODUCT',
          'Inactive products cannot be included in new stock transfers.',
        );
      }

      const srcStock = db.inventoryStocks.find(
        (s) =>
          s.tenantId === tenantId &&
          s.productId === product.id &&
          s.warehouseId === srcWh.id &&
          (s.variantId ?? null) === (body.variantId ?? null),
      );
      const available = srcStock?.availableQuantity ?? 0;
      if (body.quantity <= 0 || body.quantity > available) {
        throw makeError(
          config,
          400,
          'INSUFFICIENT_SOURCE_STOCK',
          `Transfer quantity (${body.quantity}) exceeds available stock (${available}) in ${srcWh.name}.`,
        );
      }

      if (body.sourceLocationId) {
        const srcLoc = db.storageLocations.find(
          (l) => l.id === body.sourceLocationId && l.warehouseId === srcWh.id,
        );
        if (!srcLoc) {
          throw makeError(config, 400, 'INVALID_LOCATION', 'Source location must belong to source warehouse.');
        }
      }
      if (body.destinationLocationId) {
        const dstLoc = db.storageLocations.find(
          (l) => l.id === body.destinationLocationId && l.warehouseId === dstWh.id,
        );
        if (!dstLoc) {
          throw makeError(
            config,
            400,
            'INVALID_LOCATION',
            'Destination location must belong to destination warehouse.',
          );
        }
      }

      const srcLocObj = body.sourceLocationId
        ? db.storageLocations.find((l) => l.id === body.sourceLocationId)
        : undefined;
      const dstLocObj = body.destinationLocationId
        ? db.storageLocations.find((l) => l.id === body.destinationLocationId)
        : undefined;
      const variant = body.variantId
        ? product.variants.find((v) => v.id === body.variantId)
        : undefined;

      const nowIso = new Date().toISOString();
      const created: StockTransfer = {
        id: `trf-${Date.now()}`,
        tenantId,
        transferNumber: `TRF-${Date.now().toString().slice(-6)}`,
        sourceWarehouseId: srcWh.id,
        sourceWarehouseName: srcWh.name,
        destinationWarehouseId: dstWh.id,
        destinationWarehouseName: dstWh.name,
        productId: product.id,
        productName: product.name,
        sku: variant?.sku ?? product.sku,
        variantId: variant?.id ?? null,
        variantName: variant?.name,
        sourceLocationId: srcLocObj?.id ?? null,
        sourceLocationPath: srcLocObj?.fullPath,
        destinationLocationId: dstLocObj?.id ?? null,
        destinationLocationPath: dstLocObj?.fullPath,
        quantity: Number(body.quantity),
        status: body.initialStatus,
        notes: body.notes?.trim() || undefined,
        createdByName: user.fullName,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      db.stockTransfers.unshift(created);
      return { matched: true, data: created };
    }
  }

  const transferStatusMatch = path.match(/^\/tenants\/([^/]+)\/inventory\/transfers\/([^/]+)\/status\/$/);
  if (transferStatusMatch && method === 'PATCH') {
    const [, tenantId, transferId] = transferStatusMatch;
    const user = requireAuthUser(config);
    const body = parseBody<{ status: TransferStatus }>(config.data);

    const requiredPerm: PermissionCode =
      body.status === 'approved' || body.status === 'completed'
        ? 'inventory.approve_transfer'
        : 'inventory.transfer';
    requireTenantMembership(config, user, tenantId!, requiredPerm);

    const transfer = db.stockTransfers.find(
      (t) => t.id === transferId && t.tenantId === tenantId,
    );
    if (!transfer) throw makeError(config, 404, 'TRANSFER_NOT_FOUND', 'Stock transfer not found.');

    // Prevent duplicate completion or mutating terminal states
    if (transfer.status === 'completed' || transfer.status === 'cancelled') {
      throw makeError(
        config,
        400,
        'TRANSFER_ALREADY_FINALIZED',
        `Transfer ${transfer.transferNumber} is already ${transfer.status} and cannot be modified.`,
      );
    }

    const nowIso = new Date().toISOString();

    if (body.status === 'approved') {
      transfer.approvedByName = user.fullName;
    }

    if (body.status === 'completed') {
      const srcStock = db.inventoryStocks.find(
        (s) =>
          s.tenantId === tenantId &&
          s.productId === transfer.productId &&
          s.warehouseId === transfer.sourceWarehouseId &&
          (s.variantId ?? null) === (transfer.variantId ?? null),
      );
      if (!srcStock || srcStock.availableQuantity < transfer.quantity) {
        throw makeError(
          config,
          400,
          'INSUFFICIENT_SOURCE_STOCK',
          `Cannot complete transfer: source warehouse available stock (${srcStock?.availableQuantity ?? 0}) is below ${transfer.quantity}.`,
        );
      }

      srcStock.availableQuantity -= transfer.quantity;
      srcStock.updatedAt = nowIso;

      let dstStock = db.inventoryStocks.find(
        (s) =>
          s.tenantId === tenantId &&
          s.productId === transfer.productId &&
          s.warehouseId === transfer.destinationWarehouseId &&
          (s.variantId ?? null) === (transfer.variantId ?? null),
      );
      if (!dstStock) {
        dstStock = {
          id: `stk-${Date.now()}`,
          tenantId: tenantId!,
          productId: transfer.productId,
          variantId: transfer.variantId ?? null,
          warehouseId: transfer.destinationWarehouseId,
          locationId: transfer.destinationLocationId ?? null,
          availableQuantity: transfer.quantity,
          reservedQuantity: 0,
          damagedQuantity: 0,
          updatedAt: nowIso,
        };
        db.inventoryStocks.push(dstStock);
      } else {
        dstStock.availableQuantity += transfer.quantity;
        if (transfer.destinationLocationId) dstStock.locationId = transfer.destinationLocationId;
        dstStock.updatedAt = nowIso;
      }

      db.stockMovements.unshift(
        {
          id: `mov-${Date.now()}-in`,
          tenantId: tenantId!,
          referenceNumber: transfer.transferNumber,
          productId: transfer.productId,
          productName: transfer.productName,
          sku: transfer.sku,
          variantId: transfer.variantId,
          variantName: transfer.variantName,
          warehouseId: transfer.destinationWarehouseId,
          warehouseName: transfer.destinationWarehouseName,
          locationId: transfer.destinationLocationId,
          locationPath: transfer.destinationLocationPath,
          movementType: 'Transfer In',
          quantityDelta: transfer.quantity,
          quantityAfter:
            dstStock.availableQuantity + dstStock.reservedQuantity + dstStock.damagedQuantity,
          performedByName: user.fullName,
          notes: `Received from ${transfer.sourceWarehouseName} (${transfer.transferNumber}).`,
          createdAt: nowIso,
        },
        {
          id: `mov-${Date.now()}-out`,
          tenantId: tenantId!,
          referenceNumber: transfer.transferNumber,
          productId: transfer.productId,
          productName: transfer.productName,
          sku: transfer.sku,
          variantId: transfer.variantId,
          variantName: transfer.variantName,
          warehouseId: transfer.sourceWarehouseId,
          warehouseName: transfer.sourceWarehouseName,
          locationId: transfer.sourceLocationId,
          locationPath: transfer.sourceLocationPath,
          movementType: 'Transfer Out',
          quantityDelta: -transfer.quantity,
          quantityAfter:
            srcStock.availableQuantity + srcStock.reservedQuantity + srcStock.damagedQuantity,
          performedByName: user.fullName,
          notes: `Dispatched to ${transfer.destinationWarehouseName} (${transfer.transferNumber}).`,
          createdAt: nowIso,
        },
      );

      transfer.completedAt = nowIso;
      if (!transfer.approvedByName) transfer.approvedByName = user.fullName;
      recomputeDerivedCounts(db);
    }

    transfer.status = body.status;
    transfer.updatedAt = nowIso;
    return { matched: true, data: transfer };
  }

  // Low Stock Monitoring & Purchase Requisitions
  const lowStockMatch = path.match(/^\/tenants\/([^/]+)\/inventory\/low-stock\/$/);
  if (lowStockMatch && method === 'GET') {
    const tenantId = lowStockMatch[1]!;
    const user = requireAuthUser(config);
    requireTenantMembership(config, user, tenantId, 'inventory.view');

    const warehouseFilter = (params.warehouseId as string | undefined) ?? query.get('warehouseId') ?? 'all';
    const search = ((params.search as string | undefined) ?? query.get('search') ?? '').trim().toLowerCase();

    let items: LowStockItem[] = db.inventoryStocks
      .filter((s) => s.tenantId === tenantId)
      .map(buildStockView)
      .filter((v): v is InventoryStockView => Boolean(v && v.stockStatus !== 'in_stock'))
      .map((v) => {
        const product = db.products.find((p) => p.id === v.productId);
        return {
          id: v.id,
          productId: v.productId,
          productName: v.productName,
          sku: v.sku,
          variantId: v.variantId,
          variantName: v.variantName,
          warehouseId: v.warehouseId,
          warehouseName: v.warehouseName,
          availableQuantity: v.availableQuantity,
          reorderLevel: v.reorderLevel,
          minStockLevel: v.minStockLevel,
          preferredSupplierId: product?.preferredSupplierId ?? null,
          preferredSupplierName: product?.preferredSupplierName,
          unitShortName: v.unitShortName,
        };
      });

    if (warehouseFilter && warehouseFilter !== 'all') {
      items = items.filter((i) => i.warehouseId === warehouseFilter);
    }
    if (search) {
      items = items.filter(
        (i) =>
          i.productName.toLowerCase().includes(search) ||
          i.sku.toLowerCase().includes(search),
      );
    }

    return { matched: true, data: items };
  }

  const requisitionsMatch = path.match(/^\/tenants\/([^/]+)\/inventory\/requisitions\/$/);
  if (requisitionsMatch) {
    const tenantId = requisitionsMatch[1]!;
    const user = requireAuthUser(config);
    if (method === 'GET') {
      requireTenantMembership(config, user, tenantId, 'inventory.view');
      return {
        matched: true,
        data: db.purchaseRequisitions
          .filter((r) => r.tenantId === tenantId)
          .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      };
    }
    if (method === 'POST') {
      requireTenantMembership(config, user, tenantId, 'inventory.create_requisition');
      const body = parseBody<{
        productId: string;
        warehouseId: string;
        requestedQuantity: number;
        notes?: string;
      }>(config.data);
      const product = db.products.find((p) => p.id === body.productId && p.tenantId === tenantId);
      const warehouse = db.warehouses.find(
        (w) => w.id === body.warehouseId && w.tenantId === tenantId,
      );
      if (!product || !warehouse) {
        throw makeError(config, 404, 'INVALID_REFERENCE', 'Product and warehouse are required.');
      }
      const nowIso = new Date().toISOString();
      const reqNum = nextDocumentNumber(db.docSequences, tenantId, 'PR');
      const created: PurchaseRequisition = {
        id: `req-${Date.now()}`,
        tenantId,
        requisitionNumber: reqNum,
        productId: product.id,
        productName: product.name,
        sku: product.sku,
        warehouseId: warehouse.id,
        warehouseName: warehouse.name,
        requestedQuantity: Number(body.requestedQuantity),
        preferredSupplierId: product.preferredSupplierId ?? null,
        preferredSupplierName: product.preferredSupplierName,
        notes: body.notes?.trim() || undefined,
        status: 'draft_mock',
        createdByName: user.fullName,
        createdAt: nowIso,
      };
      db.purchaseRequisitions.unshift(created);
      db.requisitions.unshift({
        id: `preq-${Date.now()}`,
        tenantId,
        requisitionNumber: reqNum,
        requestedByUserId: user.id,
        requestedByName: user.fullName,
        requiredWarehouseId: warehouse.id,
        requiredWarehouseName: warehouse.name,
        requestedDate: nowIso.slice(0, 10),
        requiredDate: new Date(Date.now() + 5 * 86400000).toISOString().slice(0, 10),
        priority: 'high',
        reason: body.notes?.trim() || `Low-stock replenishment request for ${product.sku}`,
        attachments: [],
        items: [
          {
            id: `pri-${Date.now()}`,
            productId: product.id,
            productName: product.name,
            sku: product.sku,
            unitName: product.primaryUnitName,
            requestedQuantity: Number(body.requestedQuantity),
            estimatedUnitCost: product.purchasePrice,
            preferredSupplierId: product.preferredSupplierId ?? null,
            preferredSupplierName: product.preferredSupplierName,
          },
        ],
        comments: [],
        status: 'pending_approval',
        activityHistory: [
          {
            id: `act-${Date.now()}`,
            action: 'Raised from Low Stock',
            actorName: user.fullName,
            details: `Created from Low Stock Monitoring for ${warehouse.name} (${body.requestedQuantity} ${product.primaryUnitName}).`,
            createdAt: nowIso,
          },
        ],
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      return { matched: true, data: created };
    }
  }

  // Batch & Expiry Tracking
  const batchesMatch = path.match(/^\/tenants\/([^/]+)\/inventory\/batches\/$/);
  if (batchesMatch) {
    const tenantId = batchesMatch[1]!;
    const user = requireAuthUser(config);
    if (method === 'GET') {
      requireTenantMembership(config, user, tenantId, 'inventory.view');
      const filter: BatchListParams = {
        productId: (params.productId as string | undefined) ?? query.get('productId') ?? 'all',
        warehouseId: (params.warehouseId as string | undefined) ?? query.get('warehouseId') ?? 'all',
        status:
          ((params.status as BatchListParams['status']) ??
            (query.get('status') as BatchListParams['status'])) ||
          'all',
        expiringWithinDays: params.expiringWithinDays
          ? Number(params.expiringWithinDays)
          : query.get('expiringWithinDays')
            ? Number(query.get('expiringWithinDays'))
            : undefined,
        warningThresholdDays: params.warningThresholdDays
          ? Number(params.warningThresholdDays)
          : query.get('warningThresholdDays')
            ? Number(query.get('warningThresholdDays'))
            : 30,
      };

      let list = db.inventoryBatches
        .filter((b) => b.tenantId === tenantId)
        .map((b) => ({
          ...b,
          status: computeBatchStatus(b, filter.warningThresholdDays ?? 30),
        }));

      if (filter.productId && filter.productId !== 'all') {
        list = list.filter((b) => b.productId === filter.productId);
      }
      if (filter.warehouseId && filter.warehouseId !== 'all') {
        list = list.filter((b) => b.warehouseId === filter.warehouseId);
      }
      if (filter.status && filter.status !== 'all') {
        list = list.filter((b) => b.status === filter.status);
      }
      if (filter.expiringWithinDays && filter.expiringWithinDays > 0) {
        const now = new Date('2026-12-22T00:00:00.000Z').getTime();
        const limit = now + filter.expiringWithinDays * 24 * 60 * 60 * 1000;
        list = list.filter((b) => {
          if (!b.expiryDate) return false;
          const exp = new Date(b.expiryDate).getTime();
          return exp >= now && exp <= limit;
        });
      }

      return { matched: true, data: list };
    }

    if (method === 'POST') {
      requireTenantMembership(config, user, tenantId, 'inventory.manage_batches');
      const body = parseBody<CreateBatchPayload>(config.data);
      const product = db.products.find((p) => p.id === body.productId && p.tenantId === tenantId);
      const warehouse = db.warehouses.find(
        (w) => w.id === body.warehouseId && w.tenantId === tenantId,
      );
      if (!product || !warehouse) {
        throw makeError(config, 404, 'INVALID_REFERENCE', 'Valid product and warehouse are required.');
      }
      if (product.status !== 'active') {
        throw makeError(config, 400, 'INACTIVE_PRODUCT', 'Inactive products cannot receive new batches.');
      }
      const location = body.locationId
        ? db.storageLocations.find((l) => l.id === body.locationId && l.warehouseId === warehouse.id)
        : undefined;
      const supplier = body.supplierId
        ? db.suppliers.find((s) => s.id === body.supplierId && s.tenantId === tenantId)
        : undefined;

      const created: InventoryBatch = {
        id: `bat-${Date.now()}`,
        tenantId,
        productId: product.id,
        productName: product.name,
        sku: product.sku,
        batchNumber: body.batchNumber.trim().toUpperCase(),
        warehouseId: warehouse.id,
        warehouseName: warehouse.name,
        locationId: location?.id ?? null,
        locationPath: location?.fullPath,
        manufacturingDate: body.manufacturingDate || undefined,
        expiryDate: body.expiryDate || undefined,
        quantity: Number(body.quantity),
        supplierId: supplier?.id ?? null,
        supplierName: supplier?.name,
        allocationStrategy: body.allocationStrategy,
        status: 'active',
        createdAt: new Date().toISOString(),
      };
      created.status = computeBatchStatus(created);
      db.inventoryBatches.unshift(created);
      return { matched: true, data: created };
    }
  }

  return { matched: false };
}
