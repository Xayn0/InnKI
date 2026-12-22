import {
  Eraser,
  Hand,
  Highlighter,
  LassoSelect,
  PenLine,
  Type,
  type LucideIcon,
} from 'lucide-react';
import { IconButton } from '@/shared/ui';
import { TOOL_KEYS } from '../state/shortcuts';
import { useToolStore, type ToolName } from '../state/toolStore';

const TOOLS: Array<{ name: ToolName; label: string; icon: LucideIcon; className?: string }> = [
  { name: 'pen', label: 'Pen', icon: PenLine },
  { name: 'highlighter', label: 'Highlighter', icon: Highlighter },
  { name: 'eraser', label: 'Eraser', icon: Eraser },
  { name: 'lasso', label: 'Lasso', icon: LassoSelect },
  { name: 'text', label: 'Text', icon: Type },
  // On phone-sized panes there is no room, and fingers pan anyway.
  { name: 'hand', label: 'Hand', icon: Hand, className: '@max-lg:hidden' },
];

/** Picks the active tool. */
export function ToolPicker() {
  const activeTool = useToolStore((state) => state.tool);
  const setTool = useToolStore((state) => state.setTool);

  return TOOLS.map(({ name, label, icon: Icon, className }) => (
    <IconButton
      key={name}
      label={label}
      shortcut={TOOL_KEYS[name]}
      active={activeTool === name}
      className={className}
      onClick={() => setTool(name)}
    >
      <Icon />
    </IconButton>
  ));
}
