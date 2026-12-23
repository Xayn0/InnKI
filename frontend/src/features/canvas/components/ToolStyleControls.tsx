import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui';
import { inkCssColor } from '../engine/palette';
import { useStyleChoice } from '../hooks/useStyleChoice';
import { useToolStore } from '../state/toolStore';
import { ToolStylePicker } from './ToolStylePicker';

/**
 * Color and size of the selection or the active tool: directly in the toolbar when the pane is wide
 * enough, behind a button showing the current color otherwise.
 *
 * With a tool that has no style (eraser, lasso, hand) it shows the pen's. The toolbar then keeps
 * its width, and picking a color is a shortcut back to the pen.
 */
export function ToolStyleControls() {
  const { tool, color } = useStyleChoice();
  const toolColor = useToolStore((state) => state.styles[tool].color);

  return (
    <>
      <div className="hidden @4xl:flex">
        {/* As wide as five colors, so switching tools does not move the toolbar's buttons. */}
        <ToolStylePicker colorsClassName="w-40 pointer-coarse:w-50" />
      </div>
      <Popover>
        <PopoverTrigger
          aria-label="Color and size"
          className="pressable flex size-8 shrink-0 items-center justify-center rounded-md hover:bg-surface-hover data-[state=open]:bg-surface-active pointer-coarse:size-10 @4xl:hidden"
        >
          <span
            className="size-4.5 rounded-full ring-1 ring-border-strong"
            // Several colors are selected: a button can show only one, so it is the one of the tool.
            style={{ backgroundColor: inkCssColor(color ?? toolColor) }}
          />
        </PopoverTrigger>
        <PopoverContent
          sideOffset={10}
          className="p-1.5"
          onOpenAutoFocus={(event) => event.preventDefault()}
        >
          <ToolStylePicker />
        </PopoverContent>
      </Popover>
    </>
  );
}
