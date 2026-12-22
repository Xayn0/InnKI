import { cn } from '@/shared/lib/cn';

interface SeparatorProps {
  orientation?: 'horizontal' | 'vertical';
  className?: string;
}

export function Separator({ orientation = 'horizontal', className }: SeparatorProps) {
  return (
    <div
      role="separator"
      aria-orientation={orientation}
      className={cn(
        'shrink-0 self-stretch bg-border',
        orientation === 'horizontal' ? 'h-px' : 'w-px',
        className,
      )}
    />
  );
}
