import type { ReactNode } from 'react';
import { Button } from './Button';
import { Dialog, DialogClose, DialogContent, DialogFooter } from './Dialog';

interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Ask the question: "Delete “Homework 3”?" */
  title: string;
  description?: ReactNode;
  /** Name the action ("Delete draft"), not "OK". */
  confirmLabel: string;
  tone?: 'primary' | 'danger';
  /** Runs once when confirmed; the dialog then closes itself. */
  onConfirm: () => void;
}

/** Confirms a destructive or irreversible action. Prefer undo where the action can be undone. */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  tone = 'primary',
  onConfirm,
}: ConfirmDialogProps) {
  const confirm = () => {
    onConfirm();
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title={title} description={description} size="sm">
        <DialogFooter>
          {/* First in the DOM, so Enter right after opening cancels instead of confirming. */}
          <DialogClose asChild>
            <Button>Cancel</Button>
          </DialogClose>
          <Button variant={tone} onClick={confirm}>
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
