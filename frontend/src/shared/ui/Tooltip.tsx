/** Hover and focus hints. Never put information here that touch users would miss. */
import * as RadixTooltip from '@radix-ui/react-tooltip';
import type { FocusEvent, ReactNode } from 'react';
import { Kbd } from './Kbd';

interface TooltipProps {
  content: ReactNode;
  /** Shortcut shown after the text, e.g. "Mod+Z" (see `Kbd`). */
  shortcut?: string;
  side?: RadixTooltip.TooltipContentProps['side'];
  /** A single element that accepts a ref and DOM props. */
  children: ReactNode;
}

/** Requires a `TooltipProvider` above it. */
export function Tooltip({ content, shortcut, side = 'bottom', children }: TooltipProps) {
  return (
    <RadixTooltip.Root>
      <RadixTooltip.Trigger asChild onFocus={ignorePointerFocus}>
        {children}
      </RadixTooltip.Trigger>
      <RadixTooltip.Portal>
        <RadixTooltip.Content
          side={side}
          sideOffset={6}
          collisionPadding={8}
          className="pointer-events-none z-60 flex max-w-64 origin-(--radix-tooltip-content-transform-origin) items-center gap-2 rounded-md bg-surface-raised px-2 py-1 text-xs text-fg shadow-popover select-none data-[state=delayed-open]:animate-pop-in"
        >
          {content}
          {shortcut && <Kbd shortcut={shortcut} />}
        </RadixTooltip.Content>
      </RadixTooltip.Portal>
    </RadixTooltip.Root>
  );
}

/** A closing menu returns focus to its trigger; without this the tooltip would pop up each time. */
function ignorePointerFocus(event: FocusEvent<HTMLElement>) {
  if (!event.currentTarget.matches(':focus-visible')) event.preventDefault();
}
