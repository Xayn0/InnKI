import { CalendarPlus } from 'lucide-react';
import { Button, type ButtonProps } from '@/shared/ui';
import { openStudyDialog } from '../state/studyDialogStore';

export function BookButton({ variant = 'primary' }: Pick<ButtonProps, 'variant'>) {
  return (
    <Button variant={variant} onClick={() => openStudyDialog({ type: 'book' })}>
      <CalendarPlus />
      Book a study session
    </Button>
  );
}
