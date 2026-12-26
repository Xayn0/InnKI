import { useState, type ReactNode } from 'react';
import { Button } from '@/shared/ui';

interface ConfirmInPlaceProps {
  confirmLabel: string;

  isRunning: boolean;

  isDisabled: boolean;
  onConfirm: () => void;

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
