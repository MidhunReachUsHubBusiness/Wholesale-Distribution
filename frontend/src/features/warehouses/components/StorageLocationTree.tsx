import * as React from 'react';
import { FolderTree, Pencil } from 'lucide-react';
import { Badge, type BadgeVariant } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Switch } from '@/components/ui/Switch';
import type {
  StorageLocation,
  StorageLocationLevel,
} from '@/features/warehouses/types/warehouse';

const LEVEL_INDENT: Record<StorageLocationLevel, string> = {
  zone: 'pl-0',
  rack: 'pl-5',
  shelf: 'pl-10',
  bin: 'pl-14',
};

const LEVEL_BADGE: Record<StorageLocationLevel, BadgeVariant> = {
  zone: 'accent',
  rack: 'info',
  shelf: 'neutral',
  bin: 'success',
};

function orderHierarchy(list: StorageLocation[]): StorageLocation[] {
  const byParent = new Map<string | null, StorageLocation[]>();
  for (const loc of list) {
    const key = loc.parentId ?? null;
    const arr = byParent.get(key) ?? [];
    arr.push(loc);
    byParent.set(key, arr);
  }

  const ordered: StorageLocation[] = [];
  const visit = (parentId: string | null) => {
    const children = byParent.get(parentId) ?? [];
    children.sort((a, b) => a.code.localeCompare(b.code));
    for (const child of children) {
      ordered.push(child);
      visit(child.id);
    }
  };
  visit(null);

  // Append any unmatched filtered items cleanly
  const seen = new Set(ordered.map((o) => o.id));
  for (const item of list) {
    if (!seen.has(item.id)) ordered.push(item);
  }
  return ordered;
}

export interface StorageLocationTreeProps {
  locations: StorageLocation[];
  canManage: boolean;
  onEdit: (loc: StorageLocation) => void;
  onToggleStatus: (loc: StorageLocation, nextStatus: 'active' | 'inactive') => void;
}

export const StorageLocationTree: React.FC<StorageLocationTreeProps> = ({
  locations,
  canManage,
  onEdit,
  onToggleStatus,
}) => {
  const ordered = React.useMemo(() => orderHierarchy(locations), [locations]);

  if (ordered.length === 0) {
    return (
      <EmptyState
        icon={<FolderTree className="h-5 w-5" />}
        title="No storage locations defined"
        description="Build your warehouse layout starting with Zones, then Racks, Shelves, and Bins."
      />
    );
  }

  return (
    <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-900">
      {ordered.map((loc) => (
        <div
          key={loc.id}
          className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className={`min-w-0 ${LEVEL_INDENT[loc.level]}`}>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={LEVEL_BADGE[loc.level]} className="uppercase text-[10px]">
                {loc.level}
              </Badge>
              <span className="font-medium text-sm text-slate-900 dark:text-zinc-100">
                {loc.name}
              </span>
              <span className="font-mono text-xs text-slate-500 dark:text-zinc-400">
                {loc.code}
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-zinc-400">
              {loc.warehouseName ? `${loc.warehouseName} · ` : ''}
              {loc.fullPath}
              {loc.capacityNotes ? ` · ${loc.capacityNotes}` : ''}
            </p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <Switch
              checked={loc.status === 'active'}
              disabled={!canManage}
              onChange={(checked) => onToggleStatus(loc, checked ? 'active' : 'inactive')}
            />
            {canManage && (
              <Button
                variant="ghost"
                size="xs"
                leftIcon={<Pencil className="h-3.5 w-3.5" />}
                onClick={() => onEdit(loc)}
              >
                Edit
              </Button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
};
