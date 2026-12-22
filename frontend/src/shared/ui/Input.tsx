import type { ComponentProps } from 'react';
import { cn } from '@/shared/lib/cn';
import { fieldClass } from './fieldStyles';

export function Input({ className, ...props }: ComponentProps<'input'>) {
  return <input className={cn(fieldClass, 'h-8 pointer-coarse:h-10', className)} {...props} />;
}
