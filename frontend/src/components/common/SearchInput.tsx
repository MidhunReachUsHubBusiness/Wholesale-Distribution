import * as React from 'react';
import { Search, X } from 'lucide-react';
import { Input } from '@/components/ui/Input';

export interface SearchInputProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
  'aria-label'?: string;
}

export const SearchInput: React.FC<SearchInputProps> = ({
  value,
  onChange,
  placeholder = 'Search...',
  className,
  'aria-label': ariaLabel,
}) => {
  return (
    <Input
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      aria-label={ariaLabel ?? placeholder}
      className={className}
      leftAddon={<Search className="h-4 w-4" />}
      rightAddon={
        value ? (
          <button
            type="button"
            onClick={() => onChange('')}
            aria-label="Clear search"
            className="text-slate-400 hover:text-slate-600 dark:text-zinc-500 dark:hover:text-zinc-300 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : undefined
      }
    />
  );
};
