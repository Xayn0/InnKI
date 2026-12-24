/** The frame of both dialogs here. Its height is fixed, and what is inside scrolls on its own. */
import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/cn';
import { Dialog, DialogContent } from '@/shared/ui';

interface TallDialogProps {
  title: string;
  description: string;
  /** Position and size. */
  className: string;
  onClose: () => void;
  children: ReactNode;
}

export function TallDialog({ title, description, className, onClose, children }: TallDialogProps) {
  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent
        title={title}
        description={description}
        size="lg"
        className={cn(
          'flex max-h-none flex-col overflow-hidden p-0 [&>div]:mt-3 [&>div]:min-h-0 [&>div]:flex-1 [&>h2]:px-5 [&>h2]:pt-4 [&>p]:px-5',
          className,
        )}
      >
        <div className="flex h-full flex-col border-t border-border">{children}</div>
      </DialogContent>
    </Dialog>
  );
}
