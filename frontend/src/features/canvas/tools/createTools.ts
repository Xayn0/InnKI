import type { ToolName } from '../state/toolStore';
import { EraserTool } from './EraserTool';
import { HandTool } from './HandTool';
import { InkTool } from './InkTool';
import { LassoTool } from './LassoTool';
import { TextTool } from './TextTool';
import type { Tool, ToolContext } from './Tool';

/** One instance of every tool for a canvas view. */
export function createTools(context: ToolContext): Record<ToolName, Tool> {
  return {
    pen: new InkTool('pen', context),
    highlighter: new InkTool('highlighter', context),
    eraser: new EraserTool(context),
    lasso: new LassoTool(context),
    hand: new HandTool(context),
    text: new TextTool(context),
  };
}
