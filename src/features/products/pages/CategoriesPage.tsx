import * as React from 'react';
import { FolderTree, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { SearchInput } from '@/components/common/SearchInput';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DropdownMenu, type DropdownItem } from '@/components/ui/DropdownMenu';
import { EmptyState } from '@/components/ui/EmptyState';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { CategoryFormModal } from '@/features/products/components/CategoryFormModal';
import { productService } from '@/features/products/services/productService';
import { fetchProductTaxonomies } from '@/features/products/slice/productSlice';
import type { CategoryPayload, ProductCategory } from '@/features/products/types/product';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import type { ApiError } from '@/types/api';

export const CategoriesPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId } = useTenant();
  const { can } = usePermission();
  const categories = useAppSelector((s) => s.products.categories);

  const [search, setSearch] = React.useState('');
  const [modalOpen, setModalOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<ProductCategory | null>(null);
  const [deleting, setDeleting] = React.useState<ProductCategory | null>(null);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (activeTenantId) {
      void dispatch(fetchProductTaxonomies(activeTenantId));
    }
  }, [activeTenantId, dispatch]);

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = q
      ? categories.filter(
          (c) =>
            c.name.toLowerCase().includes(q) ||
            c.description.toLowerCase().includes(q) ||
            (c.parentName?.toLowerCase().includes(q) ?? false),
        )
      : categories;
    return [...list].sort((a, b) => (a.parentName ?? a.name).localeCompare(b.parentName ?? b.name));
  }, [categories, search]);

  const handleSave = async (payload: CategoryPayload) => {
    if (!activeTenantId) return;
    try {
      if (editing) {
        await productService.updateCategory(activeTenantId, editing.id, payload);
        toast.success('Category updated');
      } else {
        await productService.createCategory(activeTenantId, payload);
        toast.success('Category created');
      }
      await dispatch(fetchProductTaxonomies(activeTenantId));
    } catch (err) {
      toast.error((err as ApiError).message || 'Unable to save category');
      throw err;
    }
  };

  const handleDelete = async () => {
    if (!activeTenantId || !deleting) return;
    setBusy(true);
    try {
      await productService.deleteCategory(activeTenantId, deleting.id);
      toast.success(`Deleted "${deleting.name}"`);
      setDeleting(null);
      await dispatch(fetchProductTaxonomies(activeTenantId));
    } catch (err) {
      toast.error((err as ApiError).message || 'Cannot delete category');
      setDeleting(null);
    } finally {
      setBusy(false);
    }
  };

  const buildActions = (row: ProductCategory): DropdownItem[] => {
    const items: DropdownItem[] = [];
    if (can('products.update')) {
      items.push({
        id: 'edit',
        label: 'Edit Category',
        icon: <Pencil className="h-3.5 w-3.5" />,
        onClick: () => {
          setEditing(row);
          setModalOpen(true);
        },
      });
    }
    if (can('products.delete')) {
      items.push({
        id: 'delete',
        label: 'Delete Category',
        icon: <Trash2 className="h-3.5 w-3.5" />,
        danger: true,
        dividerBefore: items.length > 0,
        onClick: () => setDeleting(row),
      });
    }
    return items;
  };

  const columns: TableColumn<ProductCategory>[] = [
    {
      key: 'name',
      header: 'Category',
      cell: (row) => (
        <div>
          <div className="flex items-center gap-2">
            <span className="font-medium text-slate-900 dark:text-zinc-100">
              {row.parentName ? `↳ ${row.name}` : row.name}
            </span>
            {row.parentName && <Badge variant="neutral">Subcategory of {row.parentName}</Badge>}
          </div>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">{row.description}</p>
        </div>
      ),
    },
    {
      key: 'products',
      header: 'Products',
      cell: (row) => (
        <span className="text-xs font-medium text-slate-800 dark:text-zinc-200">
          {row.productCount}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (row) => (
        <Badge variant={row.status === 'active' ? 'success' : 'neutral'} dot>
          {row.status === 'active' ? 'Active' : 'Inactive'}
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: '',
      headerClassName: 'w-12',
      className: 'text-right',
      cell: (row) => {
        const actions = buildActions(row);
        if (actions.length === 0) return null;
        return (
          <DropdownMenu
            items={actions}
            trigger={
              <Button variant="ghost" size="xs" aria-label={`Actions for ${row.name}`}>
                <MoreHorizontal className="h-4 w-4" />
              </Button>
            }
          />
        );
      },
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Product Categories"
        description="Structure your wholesale catalogue with parent categories and subcategories."
        actions={
          can('products.create') ? (
            <Button
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={() => {
                setEditing(null);
                setModalOpen(true);
              }}
            >
              Add Category
            </Button>
          ) : undefined
        }
      />

      <SearchInput
        value={search}
        onChange={setSearch}
        placeholder="Search categories or parent names..."
        className="sm:w-80"
      />

      <DataTable
        data={filtered}
        columns={columns}
        keyExtractor={(c) => c.id}
        emptyState={
          <EmptyState
            icon={<FolderTree className="h-5 w-5" />}
            title="No categories found"
            description="Create a product category to classify your wholesale inventory."
          />
        }
        mobileCardRenderer={(row) => (
          <div className="space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                  {row.parentName ? `${row.parentName} / ${row.name}` : row.name}
                </p>
                <p className="text-xs text-slate-500 dark:text-zinc-400">{row.description}</p>
              </div>
              <Badge variant={row.status === 'active' ? 'success' : 'neutral'} dot>
                {row.status}
              </Badge>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-500">{row.productCount} products</span>
              {buildActions(row).length > 0 && (
                <DropdownMenu
                  items={buildActions(row)}
                  trigger={
                    <Button variant="outline" size="xs">
                      Actions
                    </Button>
                  }
                />
              )}
            </div>
          </div>
        )}
      />

      <CategoryFormModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        category={editing}
        categories={categories}
        onSave={handleSave}
      />

      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={handleDelete}
        loading={busy}
        title="Delete category?"
        description={`Deleting "${deleting?.name}" is only permitted when no products or child categories depend on it.`}
        confirmLabel="Delete Category"
      />
    </div>
  );
};
