import * as React from 'react';
import { Layers, Pencil, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { CustomerGroupFormModal } from '@/features/customers/components/CustomerGroupFormModal';
import { customerService } from '@/features/customers/services/customerService';
import { fetchCustomerGroups } from '@/features/customers/slice/customerSlice';
import type { CustomerGroup, CustomerGroupPayload } from '@/features/customers/types/customer';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import type { ApiError } from '@/types/api';

export const CustomerGroupsPage: React.FC = () => {
  const dispatch = useAppDispatch();
  const { activeTenantId } = useTenant();
  const { can } = usePermission();
  const groups = useAppSelector((s) => s.customers.groups);

  const [modalOpen, setModalOpen] = React.useState(false);
  const [editing, setEditing] = React.useState<CustomerGroup | null>(null);

  React.useEffect(() => {
    if (activeTenantId) {
      void dispatch(fetchCustomerGroups(activeTenantId));
    }
  }, [activeTenantId, dispatch]);

  const handleSave = async (payload: CustomerGroupPayload) => {
    if (!activeTenantId) return;
    try {
      if (editing) {
        await customerService.updateCustomerGroup(activeTenantId, editing.id, payload);
        toast.success('Customer group updated');
      } else {
        await customerService.createCustomerGroup(activeTenantId, payload);
        toast.success('Customer group created');
      }
      await dispatch(fetchCustomerGroups(activeTenantId));
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not save customer group');
      throw err;
    }
  };

  const columns: TableColumn<CustomerGroup>[] = [
    {
      key: 'name',
      header: 'Customer Group',
      cell: (row) => (
        <div>
          <p className="font-medium text-slate-900 dark:text-zinc-100">{row.name}</p>
          <p className="text-xs text-slate-500 dark:text-zinc-400">{row.description}</p>
        </div>
      ),
    },
    {
      key: 'pricing',
      header: 'Default Pricing',
      cell: (row) => (
        <div className="flex items-center gap-2 text-xs">
          <Badge variant="accent">{row.defaultPriceLevel}</Badge>
          <span className="text-slate-600 dark:text-zinc-300">
            {row.defaultDiscountPercent}% default discount
          </span>
        </div>
      ),
    },
    {
      key: 'customers',
      header: 'Members',
      cell: (row) => (
        <span className="text-xs font-medium text-slate-800 dark:text-zinc-200">
          {row.customerCount}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      cell: (row) => (
        <Badge variant={row.status === 'active' ? 'success' : 'neutral'} dot>
          {row.status}
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: '',
      headerClassName: 'w-16',
      className: 'text-right',
      cell: (row) =>
        can('customers.update') ? (
          <Button
            variant="ghost"
            size="xs"
            leftIcon={<Pencil className="h-3.5 w-3.5" />}
            onClick={() => {
              setEditing(row);
              setModalOpen(true);
            }}
          >
            Edit
          </Button>
        ) : null,
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Customer Groups"
        description="Segment B2B retailers, dealers, and distributors with shared pricing levels and discount rules."
        actions={
          can('customers.create') ? (
            <Button
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={() => {
                setEditing(null);
                setModalOpen(true);
              }}
            >
              Create Group
            </Button>
          ) : undefined
        }
      />

      <DataTable
        data={groups}
        columns={columns}
        keyExtractor={(g) => g.id}
        emptyState={
          <EmptyState
            icon={<Layers className="h-5 w-5" />}
            title="No customer groups yet"
            description="Create groups like Premium Retailers or Regional Distributors."
          />
        }
      />

      <CustomerGroupFormModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        group={editing}
        onSave={handleSave}
      />
    </div>
  );
};
