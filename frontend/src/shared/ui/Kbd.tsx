import { cn } from '@/shared/lib/cn';
import { formatShortcut } from './formatShortcut';

interface KbdProps {
  /** Keys joined by "+". "Mod" means Command on Apple devices and Ctrl elsewhere: "Mod+K". */
  shortcut: string;
  className?: string;
}

export function Kbd({ shortcut, className }: KbdProps) {
  return (
    <kbd className={cn('font-sans text-xs whitespace-nowrap text-fg-muted', className)}>
      {formatShortcut(shortcut)}
    </kbd>
  );
}
