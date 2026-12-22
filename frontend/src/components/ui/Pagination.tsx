import * as React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from './Button';

export interface PaginationProps {
  page: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
}

export const Pagination: React.FC<PaginationProps> = ({
  page,
  totalPages,
  totalItems,
  pageSize,
  onPageChange,
}) => {
  if (totalItems === 0) return null;

  const start = (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, totalItems);

  const pages: number[] = [];
  const maxVisible = 5;
  let begin = Math.max(1, page - Math.floor(maxVisible / 2));
  const finish = Math.min(totalPages, begin + maxVisible - 1);
  if (finish - begin + 1 < maxVisible) {
    begin = Math.max(1, finish - maxVisible + 1);
  }
  for (let i = begin; i <= finish; i += 1) {
    pages.push(i);
  }

  return (
    <div className="flex flex-col items-center justify-between gap-3 pt-4 sm:flex-row">
      <p className="text-xs text-slate-500 dark:text-zinc-400">
        Showing <span className="font-medium text-slate-900 dark:text-zinc-200">{start}</span> to{' '}
        <span className="font-medium text-slate-900 dark:text-zinc-200">{end}</span> of{' '}
        <span className="font-medium text-slate-900 dark:text-zinc-200">{totalItems}</span> results
      </p>

      <div className="flex items-center gap-1.5">
        <Button
          variant="outline"
          size="xs"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          aria-label="Previous page"
          leftIcon={<ChevronLeft className="h-3.5 w-3.5" />}
        >
          Prev
        </Button>

        {pages.map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => onPageChange(p)}
            className={
              p === page
                ? 'h-7 min-w-7 rounded-md bg-indigo-600 px-2 text-xs font-medium text-white dark:bg-indigo-500 cursor-pointer'
                : 'h-7 min-w-7 rounded-md border border-slate-200 bg-white px-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 cursor-pointer'
            }
          >
            {p}
          </button>
        ))}

        <Button
          variant="outline"
          size="xs"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          aria-label="Next page"
          rightIcon={<ChevronRight className="h-3.5 w-3.5" />}
        >
          Next
        </Button>
      </div>
    </div>
  );
};
