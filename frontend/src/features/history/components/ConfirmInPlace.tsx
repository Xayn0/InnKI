/** Asks right where the button was, because these buttons are in a dialog already. */
import { useState, type ReactNode } from 'react';
import { Button } from '@/shared/ui';

interface ConfirmInPlaceProps {
  /** Names the action: "Delete permanently". */
  confirmLabel: string;
  /** Whether this action is running. */
  isRunning: boolean;
  /** Whether this or another action is. */
  isDisabled: boolean;
  onConfirm: () => void;
  /** What is there before. Call `ask` to put the question in its place. */
  children: (ask: () => void) => ReactNode;
}

export function ConfirmInPlace({
  confirmLabel,
  isRunning,
  isDisabled,
  onConfirm,
  children,
}: ConfirmInPlaceProps) {
  const [isAsking, setIsAsking] = useState(false);
  if (!isAsking) return children(() => setIsAsking(true));
  return (
    <>
      <Button
        variant="danger"
        size="sm"
        loading={isRunning}
        disabled={isDisabled}
        onClick={onConfirm}
      >
        {confirmLabel}
      </Button>
      <Button variant="ghost" size="sm" disabled={isDisabled} onClick={() => setIsAsking(false)}>
        Cancel
      </Button>
    </>
  );
}
