import * as React from 'react';
import { cn } from '@/utils/cn';
import { getInitials } from '@/utils/format';

export interface AvatarProps {
  src?: string | null;
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  rounded?: 'full' | 'lg';
  className?: string;
}

const sizeClasses = {
  xs: 'h-6 w-6 text-[10px]',
  sm: 'h-8 w-8 text-xs',
  md: 'h-9 w-9 text-xs',
  lg: 'h-11 w-11 text-sm',
  xl: 'h-14 w-14 text-base',
};

export const Avatar: React.FC<AvatarProps> = ({
  src,
  name,
  size = 'md',
  rounded = 'full',
  className,
}) => {
  const [imgError, setImgError] = React.useState(false);

  React.useEffect(() => {
    setImgError(false);
  }, [src]);

  const shape = rounded === 'full' ? 'rounded-full' : 'rounded-lg';

  if (src && !imgError) {
    return (
      <img
        src={src}
        alt={name}
        onError={() => setImgError(true)}
        className={cn(
          'shrink-0 object-cover border border-slate-200 dark:border-zinc-700',
          sizeClasses[size],
          shape,
          className,
        )}
      />
    );
  }

  return (
    <div
      aria-label={name}
      className={cn(
        'inline-flex shrink-0 items-center justify-center font-semibold uppercase select-none',
        'bg-slate-100 text-slate-700 border border-slate-200 dark:bg-zinc-800 dark:text-zinc-200 dark:border-zinc-700',
        sizeClasses[size],
        shape,
        className,
      )}
    >
      {getInitials(name)}
    </div>
  );
};
