import { cn } from '@/shared/lib/cn';
import { Separator } from '@/shared/ui';
import { inkCssColor } from '../engine/palette';
import { TOOL_CHOICES, useToolStore, type StyledTool, type ToolStyle } from '../state/toolStore';
import { StyleSwatch } from './StyleSwatch';

/** Diameters of the dots that stand for the small, medium and large size, in pixels. */
const SIZE_DOTS = [5, 9, 14];

interface ToolStylePickerProps {
  tool: StyledTool;
  /** While another tool is in use, the choices are only a way back to this one. */
  isActive: boolean;
  colorsClassName?: string;
}

/** Color and size choices for one tool. Picking one also activates the tool. */
export function ToolStylePicker({ tool, isActive, colorsClassName }: ToolStylePickerProps) {
  const { color, size } = useToolStore((state) => state.styles[tool]);
  const setStyle = useToolStore((state) => state.setStyle);
  const setTool = useToolStore((state) => state.setTool);
  const { colors, sizes } = TOOL_CHOICES[tool];

  const pick = (patch: Partial<ToolStyle>) => {
    setStyle(tool, patch);
    setTool(tool);
  };

  return (
    <div className={cn('flex items-center', !isActive && 'opacity-60')}>
      <div role="group" aria-label="Color" className={cn('flex', colorsClassName)}>
        {colors.map((choice) => (
          <StyleSwatch
            key={choice.value}
            kind="color"
            label={choice.label}
            selected={isActive && choice.value === color}
            onSelect={() => pick({ color: choice.value })}
            fill={inkCssColor(choice.value)}
            diameter={18}
          />
        ))}
      </div>
      <Separator orientation="vertical" className="mx-1 my-1.5" />
      <div role="group" aria-label="Size" className="flex">
        {sizes.map((choice, index) => (
          <StyleSwatch
            key={choice.value}
            kind="size"
            label={choice.label}
            selected={isActive && choice.value === size}
            onSelect={() => pick({ size: choice.value })}
            fill="currentColor"
            diameter={SIZE_DOTS[index] ?? 0}
          />
        ))}
      </div>
    </div>
  );
}
