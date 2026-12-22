import * as React from 'react';
import { Lock } from 'lucide-react';
import { Checkbox } from '@/components/ui/Checkbox';
import { Tooltip } from '@/components/ui/Tooltip';
import {
  OWNER_PROTECTED_PERMISSIONS,
  PERMISSION_CATEGORIES,
  PERMISSION_MATRIX_ROWS,
  getCategoryPermissions,
  type PermissionAction,
  type PermissionCategoryId,
  type PermissionCode,
} from '@/lib/permissions';

const ACTION_COLUMNS: { key: PermissionAction; label: string }[] = [
  { key: 'view', label: 'View' },
  { key: 'create', label: 'Create' },
  { key: 'update', label: 'Update' },
  { key: 'delete', label: 'Delete' },
  { key: 'manage', label: 'Manage' },
];

export interface PermissionMatrixProps {
  selectedPermissions: PermissionCode[];
  onChange: (next: PermissionCode[]) => void;
  isOwnerRole: boolean;
  readOnly?: boolean;
}

export const PermissionMatrix: React.FC<PermissionMatrixProps> = ({
  selectedPermissions,
  onChange,
  isOwnerRole,
  readOnly = false,
}) => {
  const selectedSet = React.useMemo(() => new Set(selectedPermissions), [selectedPermissions]);

  const toggleCode = (code: PermissionCode) => {
    if (readOnly) return;
    if (isOwnerRole && OWNER_PROTECTED_PERMISSIONS.includes(code)) return;

    const next = new Set(selectedSet);
    if (next.has(code)) {
      next.delete(code);
    } else {
      next.add(code);
    }
    onChange(Array.from(next));
  };

  const toggleCategory = (category: PermissionCategoryId) => {
    if (readOnly) return;
    const catCodes = getCategoryPermissions(category);
    const allSelected = catCodes.every((c) => selectedSet.has(c));

    const next = new Set(selectedSet);
    if (allSelected) {
      for (const code of catCodes) {
        if (isOwnerRole && OWNER_PROTECTED_PERMISSIONS.includes(code)) continue;
        next.delete(code);
      }
    } else {
      for (const code of catCodes) {
        next.add(code);
      }
    }
    onChange(Array.from(next));
  };

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50/80 dark:border-zinc-800 dark:bg-zinc-950/60">
              <th className="min-w-[240px] px-4 py-3 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                Module / Capability
              </th>
              {ACTION_COLUMNS.map((col) => (
                <th
                  key={col.key}
                  className="w-28 px-3 py-3 text-center text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-400"
                >
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>

          <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
            {PERMISSION_CATEGORIES.map((category) => {
              const rows = PERMISSION_MATRIX_ROWS.filter((r) => r.category === category.id);
              const categoryCodes = getCategoryPermissions(category.id);
              const checkedCount = categoryCodes.filter((c) => selectedSet.has(c)).length;
              const allChecked = checkedCount === categoryCodes.length && categoryCodes.length > 0;
              const partiallyChecked = checkedCount > 0 && checkedCount < categoryCodes.length;

              return (
                <React.Fragment key={category.id}>
                  {/* Category Group Header */}
                  <tr className="bg-slate-50/60 dark:bg-zinc-950/40">
                    <td colSpan={ACTION_COLUMNS.length + 1} className="px-4 py-2.5">
                      <div className="flex items-center justify-between gap-4">
                        <Checkbox
                          checked={allChecked}
                          indeterminate={partiallyChecked}
                          disabled={readOnly}
                          onChange={() => toggleCategory(category.id)}
                          label={category.label}
                          description={category.description}
                        />
                        <span className="text-[11px] font-medium text-slate-500 dark:text-zinc-400 shrink-0">
                          {checkedCount} / {categoryCodes.length} enabled
                        </span>
                      </div>
                    </td>
                  </tr>

                  {/* Resource Rows */}
                  {rows.map((row) => (
                    <tr
                      key={row.id}
                      className="transition-colors hover:bg-slate-50/60 dark:hover:bg-zinc-800/30"
                    >
                      <td className="px-4 py-3">
                        <p className="text-xs font-medium text-slate-900 dark:text-zinc-100">
                          {row.name}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-500 dark:text-zinc-400">
                          {row.description}
                        </p>
                      </td>

                      {ACTION_COLUMNS.map((col) => {
                        const actionDef = row.actions[col.key];
                        if (!actionDef) {
                          return (
                            <td
                              key={col.key}
                              className="px-3 py-3 text-center text-xs text-slate-300 dark:text-zinc-700"
                            >
                              &mdash;
                            </td>
                          );
                        }

                        const checked = selectedSet.has(actionDef.code);
                        const lockedForOwner =
                          isOwnerRole && OWNER_PROTECTED_PERMISSIONS.includes(actionDef.code);

                        return (
                          <td key={col.key} className="px-3 py-3 text-center">
                            <Tooltip
                              content={
                                lockedForOwner
                                  ? `${actionDef.label} (Required for Business Owner)`
                                  : actionDef.label
                              }
                            >
                              <div className="inline-flex items-center justify-center gap-1">
                                <Checkbox
                                  aria-label={`${row.name} ${actionDef.label}`}
                                  checked={checked}
                                  disabled={readOnly || lockedForOwner}
                                  onChange={() => toggleCode(actionDef.code)}
                                />
                                {lockedForOwner && (
                                  <Lock
                                    className="h-3 w-3 text-slate-400 dark:text-zinc-500"
                                    aria-hidden="true"
                                  />
                                )}
                              </div>
                            </Tooltip>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
