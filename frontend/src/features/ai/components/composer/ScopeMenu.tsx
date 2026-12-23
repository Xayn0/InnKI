import { Lasso, NotebookPen, ScanEye } from 'lucide-react';
import type { CanvasContext } from '../../protocol';
import { useSettingsStore } from '../../state/settingsStore';
import { ComposerMenu, type ComposerMenuOption } from './ComposerMenu';

type Scope = CanvasContext['scope'];

const CANVAS_SCOPES: readonly ComposerMenuOption<Scope>[] = [
  {
    value: 'visible',
    label: 'Visible area',
    icon: ScanEye,
    hint: 'What is on your screen right now',
  },
  {
    value: 'document',
    label: 'Whole canvas',
    icon: NotebookPen,
    hint: 'Everything on it. Takes longer',
  },
];

const PDF_SCOPES: readonly ComposerMenuOption<Scope>[] = [
  {
    value: 'visible',
    label: 'This page',
    icon: ScanEye,
    hint: 'What is on your screen right now, with your notes',
  },
  {
    value: 'document',
    label: 'Whole PDF',
    icon: NotebookPen,
    hint: 'As many pages as fit. Takes longer',
  },
];

interface ScopeMenuProps {
  hasSelection: boolean;
  isPdf: boolean;
}

/** What the assistant looks at. A selection always comes first, so then there is nothing to choose. */
export function ScopeMenu({ hasSelection, isPdf }: ScopeMenuProps) {
  const scope = useSettingsStore((state) => state.scope);
  const setScope = useSettingsStore((state) => state.setScope);
  if (hasSelection) {
    return (
      <span
        title="The assistant looks at your selection"
        className="inline-flex h-7 items-center gap-1.5 rounded-md bg-accent-soft px-1.5 text-xs text-accent pointer-coarse:h-10 pointer-coarse:px-2 pointer-coarse:text-sm"
      >
        <Lasso aria-hidden className="size-3.5" />
        Selection
      </span>
    );
  }
  return (
    <ComposerMenu
      name="Looks at"
      options={isPdf ? PDF_SCOPES : CANVAS_SCOPES}
      value={scope}
      onValueChange={setScope}
    />
  );
}
