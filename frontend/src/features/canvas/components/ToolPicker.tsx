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
import { TOOL_KEYS, TOOL_LABELS } from '../state/shortcuts';
import { useToolStore, type ToolName } from '../state/toolStore';

const TOOLS: Array<{ name: ToolName; icon: LucideIcon; className?: string }> = [
  { name: 'pen', icon: PenLine },
  { name: 'highlighter', icon: Highlighter },
  { name: 'eraser', icon: Eraser },
  { name: 'lasso', icon: LassoSelect },
  { name: 'text', icon: Type },

  { name: 'hand', icon: Hand, className: '@max-lg:hidden' },
];

export function ToolPicker() {
  const activeTool = useToolStore((state) => state.tool);
  const setTool = useToolStore((state) => state.setTool);

  return TOOLS.map(({ name, icon: Icon, className }) => (
    <IconButton
      key={name}
      label={TOOL_LABELS[name]}
      shortcut={TOOL_KEYS[name]}
      active={activeTool === name}
      className={className}
      onClick={() => setTool(name)}
    >
      <Icon />
    </IconButton>
  ));
}
