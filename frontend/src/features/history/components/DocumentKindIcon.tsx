import { FileText, StickyNote } from 'lucide-react';
import type { DocumentKind } from '@/services/persistence';
import { cn } from '@/shared/lib/cn';

interface DocumentKindIconProps {
  kind: DocumentKind;
  className?: string;
}

export function DocumentKindIcon({ kind, className }: DocumentKindIconProps) {
  const Icon = kind === 'pdf' ? FileText : StickyNote;
  return <Icon aria-hidden className={cn('size-4 shrink-0 text-fg-muted', className)} />;
}
