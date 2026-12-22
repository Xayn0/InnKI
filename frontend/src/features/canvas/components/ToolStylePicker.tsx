import { Separator } from '@/shared/ui';
import { inkCssColor } from '../engine/palette';
import { TOOL_CHOICES, useToolStore, type StyledTool, type ToolStyle } from '../state/toolStore';
import { StyleSwatch } from './StyleSwatch';

/** Diameters of the dots that stand for the small, medium and large size, in pixels. */
const SIZE_DOTS = [5, 9, 14];

/** Color and size choices for one tool. Picking one also activates the tool. */
export function ToolStylePicker({ tool }: { tool: StyledTool }) {
  const { color, size } = useToolStore((state) => state.styles[tool]);
  const setStyle = useToolStore((state) => state.setStyle);
  const setTool = useToolStore((state) => state.setTool);
  const { colors, sizes } = TOOL_CHOICES[tool];

  const pick = (patch: Partial<ToolStyle>) => {
    setStyle(tool, patch);
    setTool(tool);
  };

  return (
    <div className="flex items-center">
      {/* As wide as five swatches, so switching tools does not move the toolbar's buttons. */}
      <div role="group" aria-label="Color" className="flex w-40 pointer-coarse:w-50">
        {colors.map((choice) => (
          <StyleSwatch
            key={choice.value}
            label={choice.label}
            selected={choice.value === color}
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
            label={choice.label}
            selected={choice.value === size}
            onSelect={() => pick({ size: choice.value })}
            fill="currentColor"
            diameter={SIZE_DOTS[index] ?? 0}
          />
        ))}
      </div>
    </div>
  );
}
