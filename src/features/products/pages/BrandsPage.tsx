import * as React from 'react';
import { MoreHorizontal, Pencil, Plus, Tag, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { SearchInput } from '@/components/common/SearchInput';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { DropdownMenu, type DropdownItem } from '@/components/ui/DropdownMenu';
import { EmptyState } from '@/components/ui/EmptyState';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { BrandFormModal } from '@/features/products/components/BrandFormModal';
import { productService } from '@/features/products/services/productService';
import { fetchProductTaxonomies } from '@/features/products/slice/productSlice';
import type { BrandPayload, ProductBrand } from '@/features/products/types/product';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import type { ApiError } from '@/types/api';

export const BrandsPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId } = useTenant();
  const { can } = usePermission();
  const brands = useAppSelector((s) => s.products.brands);

  const [search, setSearch] = React.useState('');
  const [modalOpen, setModalOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<ProductBrand | null>(null);
  const [deleting, setDeleting] = React.useState<ProductBrand | null>(null);
  const [busy, setBusy] = React.useState(false);

  React.useEffect(() => {
    if (activeTenantId) {
      void dispatch(fetchProductTaxonomies(activeTenantId));
    }
  }, [activeTenantId, dispatch]);

  const filtered = React.useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return brands;
    return brands.filter(
      (b) => b.name.toLowerCase().includes(q) || b.description.toLowerCase().includes(q),
    );
  }, [brands, search]);

  const handleSave = async (payload: BrandPayload) => {
    if (!activeTenantId) return;
    try {
      if (editing) {
        await productService.updateBrand(activeTenantId, editing.id, payload);
        toast.success('Brand updated');
      } else {
        await productService.createBrand(activeTenantId, payload);
        toast.success('Brand created');
      }
      await dispatch(fetchProductTaxonomies(activeTenantId));
    } catch (err) {
      toast.error((err as ApiError).message || 'Unable to save brand');
      throw err;
    }
  };

  const handleDelete = async () => {
    if (!activeTenantId || !deleting) return;
    setBusy(true);
    try {
      await productService.deleteBrand(activeTenantId, deleting.id);
      toast.success(`Deleted "${deleting.name}"`);
      setDeleting(null);
      await dispatch(fetchProductTaxonomies(activeTenantId));
    } catch (err) {
      toast.error((err as ApiError).message || 'Cannot delete brand');
      setDeleting(null);
    } finally {
      setBusy(false);
    }
  };

  const buildActions = (row: ProductBrand): DropdownItem[] => {
    const items: DropdownItem[] = [];
    if (can('products.update')) {
      items.push({
        id: 'edit',
        label: 'Edit Brand',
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
        label: 'Delete Brand',
        icon: <Trash2 className="h-3.5 w-3.5" />,
        danger: true,
        dividerBefore: items.length > 0,
        onClick: () => setDeleting(row),
      });
    }
    return items;
  };

  const columns: TableColumn<ProductBrand>[] = [
    {
      key: 'brand',
      header: 'Brand',
      cell: (row) => (
        <div className="flex items-center gap-3">
          <Avatar src={row.logoUrl} name={row.name} size="sm" rounded="lg" />
          <div>
            <p className="font-medium text-slate-900 dark:text-zinc-100">{row.name}</p>
            <p className="text-xs text-slate-500 dark:text-zinc-400">{row.description}</p>
          </div>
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
        title="Product Brands"
        description="Maintain manufacturer and private-label brands across your catalogue."
        actions={
          can('products.create') ? (
            <Button
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={() => {
                setEditing(null);
                setModalOpen(true);
              }}
            >
              Add Brand
            </Button>
          ) : undefined
        }
      />

      <SearchInput
        value={search}
        onChange={setSearch}
        placeholder="Search brands..."
        className="sm:w-80"
      />

      <DataTable
        data={filtered}
        columns={columns}
        keyExtractor={(b) => b.id}
        emptyState={
          <EmptyState
            icon={<Tag className="h-5 w-5" />}
            title="No brands found"
            description="Create a brand to group products by manufacturer."
          />
        }
      />

      <BrandFormModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        brand={editing}
        onSave={handleSave}
      />

      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        onConfirm={handleDelete}
        loading={busy}
        title="Delete brand?"
        description={`Delete "${deleting?.name}"? Brands assigned to active products cannot be deleted.`}
        confirmLabel="Delete Brand"
      />
    </div>
  );
};
