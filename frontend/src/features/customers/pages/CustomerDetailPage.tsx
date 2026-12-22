import * as React from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CreditCard, History, Pencil, Users } from 'lucide-react';
import { toast } from 'sonner';
import { useAppDispatch, useAppSelector } from '@/app/store/hooks';
import { PageHeader } from '@/components/common/PageHeader';
import { AlertBanner } from '@/components/feedback/AlertBanner';
import { PageSkeleton } from '@/components/feedback/PageSkeleton';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { FormField } from '@/components/ui/FormField';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { DataTable, type TableColumn } from '@/components/ui/Table';
import { Tabs } from '@/components/ui/Tabs';
import { customerService } from '@/features/customers/services/customerService';
import { fetchCustomerGroups } from '@/features/customers/slice/customerSlice';
import type { Customer, CustomerProductDiscount } from '@/features/customers/types/customer';
import { usePermission } from '@/features/permissions/hooks/usePermission';
import { salesService } from '@/features/sales/services/salesService';
import type { SalesOrder } from '@/features/sales/types/sales';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import type { ApiError } from '@/types/api';
import { formatCurrency, formatDateTime } from '@/utils/format';

export const CustomerDetailPage: React.FC = () => {
  const { customerId } = useParams<{ customerId: string }>();
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { activeTenantId, activeTenant } = useTenant();
  const { can } = usePermission();
  const groups = useAppSelector((s) => s.customers.groups);
  const currency = activeTenant?.preferences.currency ?? 'INR';

  const [tab, setTab] = React.useState('overview');
  const [customer, setCustomer] = React.useState<Customer | null>(null);
  const [customerOrders, setCustomerOrders] = React.useState<SalesOrder[]>([]);
  const [loading, setLoading] = React.useState(true);

  const [groupModalOpen, setGroupModalOpen] = React.useState(false);
  const [creditModalOpen, setCreditModalOpen] = React.useState(false);
  const [selectedGroupId, setSelectedGroupId] = React.useState('');
  const [newCreditLimit, setNewCreditLimit] = React.useState(0);
  const [savingQuick, setSavingQuick] = React.useState(false);

  const loadCustomer = React.useCallback(async () => {
    if (!activeTenantId || !customerId) return;
    setLoading(true);
    try {
      const [c, ordersRes] = await Promise.all([
        customerService.getCustomerById(activeTenantId, customerId),
        can('sales.view')
          ? salesService
              .getOrders(activeTenantId, { customerId, pageSize: 20 })
              .then((r) => r.items)
              .catch(() => [])
          : Promise.resolve([]),
      ]);
      setCustomer(c);
      setCustomerOrders(ordersRes);
      setSelectedGroupId(c.groupId ?? '');
      setNewCreditLimit(c.financial.creditLimit);
    } catch (err) {
      toast.error((err as ApiError).message || 'Customer not found');
      navigate('/app/customers');
    } finally {
      setLoading(false);
    }
  }, [activeTenantId, customerId, navigate]);

  React.useEffect(() => {
    if (activeTenantId) {
      void dispatch(fetchCustomerGroups(activeTenantId));
    }
    void loadCustomer();
  }, [activeTenantId, dispatch, loadCustomer]);

  const handleSaveGroup = async () => {
    if (!activeTenantId || !customer) return;
    setSavingQuick(true);
    try {
      await customerService.updateCustomer(activeTenantId, customer.id, {
        groupId: selectedGroupId || null,
      });
      toast.success('Customer group updated');
      setGroupModalOpen(false);
      await loadCustomer();
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not update group');
    } finally {
      setSavingQuick(false);
    }
  };

  const handleSaveCredit = async () => {
    if (!activeTenantId || !customer) return;
    setSavingQuick(true);
    try {
      await customerService.updateCustomer(activeTenantId, customer.id, {
        creditLimit: Number(newCreditLimit),
      });
      toast.success('Credit limit updated');
      setCreditModalOpen(false);
      await loadCustomer();
    } catch (err) {
      toast.error((err as ApiError).message || 'Could not update credit limit');
    } finally {
      setSavingQuick(false);
    }
  };

  if (loading || !customer) return <PageSkeleton />;

  const discountColumns: TableColumn<CustomerProductDiscount>[] = [
    { key: 'name', header: 'Product', cell: (r) => r.productName },
    { key: 'sku', header: 'SKU', cell: (r) => <span className="font-mono text-xs">{r.productSku}</span> },
    { key: 'disc', header: 'Discount %', cell: (r) => `${r.discountPercent}%` },
    {
      key: 'price',
      header: 'Custom Rate',
      cell: (r) => (r.customPrice ? formatCurrency(r.customPrice, currency) : '—'),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={customer.name}
        description={`${customer.code} · ${customer.customerType} · ${customer.groupName ?? 'Ungrouped'}`}
        badge={
          <Badge variant={customer.status === 'active' ? 'success' : 'neutral'} dot>
            {customer.status}
          </Badge>
        }
        actions={
          <>
            <Link to="/app/customers">
              <Button variant="outline" size="sm" leftIcon={<ArrowLeft className="h-3.5 w-3.5" />}>
                All Customers
              </Button>
            </Link>
            {can('customers.update') && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={<Users className="h-3.5 w-3.5" />}
                  onClick={() => setGroupModalOpen(true)}
                >
                  Change Group
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={<CreditCard className="h-3.5 w-3.5" />}
                  onClick={() => setCreditModalOpen(true)}
                >
                  Update Credit Limit
                </Button>
                <Link to={`/app/customers/${customer.id}/edit`}>
                  <Button size="sm" leftIcon={<Pencil className="h-3.5 w-3.5" />}>
                    Edit Customer
                  </Button>
                </Link>
              </>
            )}
          </>
        }
      />

      <Tabs
        activeTab={tab}
        onChange={setTab}
        items={[
          { id: 'overview', label: 'Overview' },
          { id: 'purchases', label: 'Purchase History' },
          {
            id: 'pricing',
            label: 'Pricing & Discounts',
            badge: customer.pricing.productDiscounts.length,
          },
          { id: 'balance', label: 'Outstanding Balance' },
          { id: 'addresses', label: 'Addresses' },
          { id: 'activity', label: 'Activity History' },
        ]}
      />

      {tab === 'overview' && (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Account Summary</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5 text-xs">
              <Row label="Contact Person" value={customer.contactPerson} />
              <Row label="Email" value={customer.email} />
              <Row label="Phone" value={customer.phone} />
              <Row label="Customer Group" value={customer.groupName ?? 'Ungrouped'} />
              <Row label="GSTIN" value={customer.tax.gstin || 'Unregistered'} mono />
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle>Credit &amp; Billing Snapshot</CardTitle>
                <Button
                  variant="ghost"
                  size="xs"
                  leftIcon={<History className="h-3.5 w-3.5" />}
                  onClick={() => setTab('purchases')}
                >
                  View History
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-2.5 text-xs">
              <Row
                label="Credit Limit"
                value={formatCurrency(customer.financial.creditLimit, currency)}
              />
              <Row
                label="Outstanding Balance (Mock)"
                value={formatCurrency(customer.financial.outstandingBalance, currency)}
              />
              <Row label="Payment Terms" value={customer.financial.paymentTerms} />
              <Row
                label="Preferred Payment"
                value={customer.financial.preferredPaymentMethod}
              />
              <Row
                label="Price Level"
                value={`${customer.pricing.defaultPriceLevel} (${customer.pricing.discountPercent}% discount)`}
              />
            </CardContent>
          </Card>
        </div>
      )}

      {tab === 'purchases' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-xs text-slate-500">Live Wholesale Sales Orders placed by {customer.name}.</p>
            {can('sales.create_order') && (
              <Link to="/app/sales/orders/new">
                <Button size="xs" variant="outline">
                  New Sales Order
                </Button>
              </Link>
            )}
          </div>
          <Card>
            <CardContent className="divide-y divide-slate-100 p-0 text-xs dark:divide-zinc-800">
              {customerOrders.length === 0 ? (
                <p className="p-5 text-slate-500">No sales orders recorded for this customer yet.</p>
              ) : (
                customerOrders.map((so) => (
                  <div key={so.id} className="flex items-center justify-between px-5 py-3">
                    <div>
                      <Link
                        to={`/app/sales/orders/${so.id}`}
                        className="font-mono font-semibold text-indigo-600 hover:underline dark:text-indigo-400"
                      >
                        {so.orderNumber}
                      </Link>
                      <p className="text-slate-500">
                        {so.warehouseName} &middot; {formatCurrency(so.grandTotal, currency)}
                      </p>
                    </div>
                    <Badge variant={so.status === 'delivered' ? 'success' : 'info'}>
                      {so.status.replace(/_/g, ' ')}
                    </Badge>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === 'pricing' && (
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Default Pricing Tier</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
              <Row label="Price Level" value={customer.pricing.defaultPriceLevel} />
              <Row label="Base Discount" value={`${customer.pricing.discountPercent}%`} />
              {customer.pricing.priceRuleNotes && (
                <p className="pt-2 text-slate-600 dark:text-zinc-300">
                  {customer.pricing.priceRuleNotes}
                </p>
              )}
            </CardContent>
          </Card>

          <DataTable
            data={customer.pricing.productDiscounts}
            columns={discountColumns}
            keyExtractor={(d) => d.id}
            emptyState={
              <EmptyState
                title="No product-specific overrides"
                description="This customer uses the default group/customer pricing tier across all products."
              />
            }
          />
        </div>
      )}

      {tab === 'balance' && (
        <div className="space-y-4">
          <AlertBanner
            variant="info"
            message="Receivables aging and ledger postings are mock placeholders prior to the Finance module."
          />
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Card padding="md">
              <p className="text-xs text-slate-500">Credit Limit</p>
              <p className="mt-1 text-xl font-semibold text-slate-900 dark:text-zinc-100">
                {formatCurrency(customer.financial.creditLimit, currency)}
              </p>
            </Card>
            <Card padding="md">
              <p className="text-xs text-slate-500">Outstanding (Mock)</p>
              <p className="mt-1 text-xl font-semibold text-slate-900 dark:text-zinc-100">
                {formatCurrency(customer.financial.outstandingBalance, currency)}
              </p>
            </Card>
            <Card padding="md">
              <p className="text-xs text-slate-500">Available Credit</p>
              <p className="mt-1 text-xl font-semibold text-emerald-600 dark:text-emerald-400">
                {formatCurrency(
                  Math.max(0, customer.financial.creditLimit - customer.financial.outstandingBalance),
                  currency,
                )}
              </p>
            </Card>
          </div>
        </div>
      )}

      {tab === 'addresses' && (
        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle>Billing Address</CardTitle>
            </CardHeader>
            <CardContent className="text-xs leading-relaxed text-slate-700 dark:text-zinc-300">
              <p>{customer.billingAddress.addressLine1}</p>
              {customer.billingAddress.addressLine2 && <p>{customer.billingAddress.addressLine2}</p>}
              <p>
                {customer.billingAddress.city}, {customer.billingAddress.state}{' '}
                {customer.billingAddress.postalCode}
              </p>
              <p>{customer.billingAddress.country}</p>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Shipping Address</CardTitle>
            </CardHeader>
            <CardContent className="text-xs leading-relaxed text-slate-700 dark:text-zinc-300">
              <p>{customer.shippingAddress.addressLine1}</p>
              {customer.shippingAddress.addressLine2 && <p>{customer.shippingAddress.addressLine2}</p>}
              <p>
                {customer.shippingAddress.city}, {customer.shippingAddress.state}{' '}
                {customer.shippingAddress.postalCode}
              </p>
              <p>{customer.shippingAddress.country}</p>
            </CardContent>
          </Card>
        </div>
      )}

      {tab === 'activity' && (
        <Card>
          <CardHeader>
            <CardTitle>Activity History</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-xs">
            <p className="text-slate-700 dark:text-zinc-300">
              Customer created on {formatDateTime(customer.createdAt)}.
            </p>
            <p className="text-slate-500 dark:text-zinc-400">
              Last modified {formatDateTime(customer.updatedAt)}.
            </p>
          </CardContent>
        </Card>
      )}

      <Modal
        open={groupModalOpen}
        onClose={() => setGroupModalOpen(false)}
        title="Change Customer Group"
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setGroupModalOpen(false)}>
              Cancel
            </Button>
            <Button loading={savingQuick} onClick={() => void handleSaveGroup()}>
              Save Group
            </Button>
          </>
        }
      >
        <FormField label="Customer Group">
          <Select
            value={selectedGroupId}
            onChange={(e) => setSelectedGroupId(e.target.value)}
            options={[
              { value: '', label: 'Ungrouped' },
              ...groups.map((g) => ({ value: g.id, label: g.name })),
            ]}
          />
        </FormField>
      </Modal>

      <Modal
        open={creditModalOpen}
        onClose={() => setCreditModalOpen(false)}
        title="Update Credit Limit"
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setCreditModalOpen(false)}>
              Cancel
            </Button>
            <Button loading={savingQuick} onClick={() => void handleSaveCredit()}>
              Save Limit
            </Button>
          </>
        }
      >
        <FormField label="New Credit Limit">
          <Input
            type="number"
            min="0"
            value={newCreditLimit}
            onChange={(e) => setNewCreditLimit(Number(e.target.value))}
          />
        </FormField>
      </Modal>
    </div>
  );
};

const Row: React.FC<{ label: string; value: string; mono?: boolean }> = ({
  label,
  value,
  mono,
}) => (
  <div className="flex justify-between gap-4 border-b border-slate-100 pb-2 last:border-0 last:pb-0 dark:border-zinc-800">
    <span className="text-slate-500 dark:text-zinc-400">{label}</span>
    <span className={`text-right font-medium text-slate-900 dark:text-zinc-100 ${mono ? 'font-mono' : ''}`}>
      {value}
    </span>
  </div>
);
