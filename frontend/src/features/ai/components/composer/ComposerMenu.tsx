import { ChevronDown, type LucideIcon } from 'lucide-react';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/shared/ui';

export interface ComposerMenuOption<T extends string> {
  value: T;
  label: string;
  icon: LucideIcon;
  /** What choosing it means. */
  hint: string;
}

interface ComposerMenuProps<T extends string> {
  /** What is being chosen, for screen readers. */
  name: string;
  options: readonly ComposerMenuOption<T>[];
  value: T;
  onValueChange: (value: T) => void;
}

/** A setting of the next question that shows only what is chosen, and the choices on a tap. */
export function ComposerMenu<T extends string>({
  name,
  options,
  value,
  onValueChange,
}: ComposerMenuProps<T>) {
  const selected = options.find((option) => option.value === value);
  if (!selected) return null;
  const { label, icon: Icon } = selected;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          size="sm"
          variant="ghost"
          aria-label={`${name}: ${label}`}
          className="px-1.5 font-normal text-fg-muted hover:text-fg data-[state=open]:bg-surface-active pointer-coarse:px-2"
        >
          <Icon aria-hidden className="size-3.5!" />
          {label}
          <ChevronDown aria-hidden className="-ml-0.5 size-3!" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-64">
        <DropdownMenuRadioGroup
          value={value}
          onValueChange={(next) => {
            const option = options.find((candidate) => candidate.value === next);
            if (option) onValueChange(option.value);
          }}
        >
          {options.map((option) => (
            <DropdownMenuRadioItem key={option.value} value={option.value}>
              {option.label}
              <span className="block text-xs text-pretty text-fg-muted">{option.hint}</span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
