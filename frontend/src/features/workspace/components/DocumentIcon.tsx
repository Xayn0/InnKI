import { FileText, PencilLine } from 'lucide-react';
import type { DocumentMeta } from '@/services/persistence';
import { cn } from '@/shared/lib/cn';

interface DocumentIconProps {
  kind: DocumentMeta['kind'];
  className?: string;
}

/** Tells a PDF from a draft wherever documents are listed. */
export function DocumentIcon({ kind, className }: DocumentIconProps) {
  const Icon = kind === 'pdf' ? FileText : PencilLine;
  return <Icon aria-hidden className={cn('size-4 shrink-0', className)} />;
}
