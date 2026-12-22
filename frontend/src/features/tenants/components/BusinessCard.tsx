import * as React from 'react';
import { ArrowRight, CheckCircle2 } from 'lucide-react';
import { Avatar } from '@/components/ui/Avatar';
import { Badge, type BadgeVariant } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent } from '@/components/ui/Card';
import type { BusinessStatus, UserBusinessMembership } from '@/types/tenant';

const statusConfig: Record<BusinessStatus, { label: string; variant: BadgeVariant }> = {
  active: { label: 'Active', variant: 'success' },
  pending_setup: { label: 'Pending Setup', variant: 'warning' },
  suspended: { label: 'Suspended', variant: 'danger' },
};

export interface BusinessCardProps {
  membership: UserBusinessMembership;
  isCurrent: boolean;
  onOpen: (membership: UserBusinessMembership) => void;
}

export const BusinessCard: React.FC<BusinessCardProps> = ({
  membership,
  isCurrent,
  onOpen,
}) => {
  const statusInfo = statusConfig[membership.tenantStatus];

  return (
    <Card className="flex flex-col justify-between transition-colors hover:border-slate-300 dark:hover:border-zinc-700">
      <CardContent className="p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <Avatar
              src={membership.tenantLogoUrl}
              name={membership.tenantName}
              size="lg"
              rounded="lg"
            />
            <div className="min-w-0">
              <h3 className="truncate text-sm font-semibold text-slate-900 dark:text-zinc-100">
                {membership.tenantName}
              </h3>
              <p className="truncate text-xs text-slate-500 dark:text-zinc-400">
                {membership.tenantCategory}
              </p>
            </div>
          </div>

          <Badge variant={statusInfo.variant} dot>
            {statusInfo.label}
          </Badge>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3.5 dark:border-zinc-800">
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-slate-500 dark:text-zinc-400">Role:</span>
            <Badge variant={membership.isOwner ? 'accent' : 'neutral'}>
              {membership.roleName}
            </Badge>
            {isCurrent && (
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Active
              </span>
            )}
          </div>

          <Button
            size="sm"
            variant={isCurrent ? 'secondary' : 'outline'}
            disabled={membership.tenantStatus === 'suspended'}
            onClick={() => onOpen(membership)}
            rightIcon={<ArrowRight className="h-3.5 w-3.5" />}
          >
            Open Business
          </Button>
        </div>
      </CardContent>
    </Card>
  );
};
