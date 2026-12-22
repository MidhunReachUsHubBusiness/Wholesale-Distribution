import * as React from 'react';
import { Building2, Calendar, Mail, Phone, ShieldCheck } from 'lucide-react';
import { Avatar } from '@/components/ui/Avatar';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { useTenant } from '@/features/tenants/hooks/useTenant';
import type { Employee } from '@/types/employee';
import { formatDate } from '@/utils/format';

export interface EmployeeDetailModalProps {
  employee: Employee | null;
  onClose: () => void;
  onEdit?: (employee: Employee) => void;
}

export const EmployeeDetailModal: React.FC<EmployeeDetailModalProps> = ({
  employee,
  onClose,
  onEdit,
}) => {
  const { activeTenant } = useTenant();

  if (!employee) return null;

  return (
    <Modal
      open={Boolean(employee)}
      onClose={onClose}
      title="Employee Profile"
      size="md"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
          {onEdit && (
            <Button
              onClick={() => {
                onClose();
                onEdit(employee);
              }}
            >
              Edit Employee
            </Button>
          )}
        </>
      }
    >
      <div className="space-y-5">
        <div className="flex items-center gap-4">
          <Avatar src={employee.avatarUrl} name={employee.fullName} size="xl" />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
                {employee.fullName}
              </h3>
              <Badge variant={employee.status === 'active' ? 'success' : 'neutral'} dot>
                {employee.status === 'active' ? 'Active' : 'Inactive'}
              </Badge>
            </div>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">
              {employee.roleName} &middot; {employee.department}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 p-4 text-xs sm:grid-cols-2 dark:border-zinc-800">
          <DetailItem icon={<Mail className="h-3.5 w-3.5" />} label="Email" value={employee.email} />
          <DetailItem icon={<Phone className="h-3.5 w-3.5" />} label="Phone" value={employee.phone} />
          <DetailItem
            icon={<ShieldCheck className="h-3.5 w-3.5" />}
            label="Assigned Role"
            value={employee.roleName}
          />
          <DetailItem
            icon={<Building2 className="h-3.5 w-3.5" />}
            label="Branch"
            value={employee.branchName || 'Head Office'}
          />
          <DetailItem
            icon={<Calendar className="h-3.5 w-3.5" />}
            label="Date Joined"
            value={formatDate(employee.dateJoined, activeTenant?.preferences.dateFormat)}
          />
        </div>
      </div>
    </Modal>
  );
};

const DetailItem: React.FC<{
  icon: React.ReactNode;
  label: string;
  value: string;
}> = ({ icon, label, value }) => (
  <div>
    <p className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-zinc-400">
      {icon}
      <span>{label}</span>
    </p>
    <p className="mt-0.5 font-medium text-slate-900 dark:text-zinc-100">{value}</p>
  </div>
);
