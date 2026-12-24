/**
 * Tool settings shared by all open canvases: the active tool, ink colors and sizes, and whether
 * fingers draw or pan. Preferences persist in localStorage; the active tool does not.
 */
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { quietStorage } from '@/shared/lib/storage';
import type { InkColor } from '../model/types';

export type ToolName = 'pen' | 'highlighter' | 'eraser' | 'lasso' | 'hand' | 'text';

/** Tools that have a color and a size. */
export type StyledTool = 'pen' | 'highlighter' | 'text';

export interface ToolStyle {
  color: InkColor;
  size: number;
}

export interface ColorChoice {
  value: InkColor;
  label: string;
}

export interface SizeChoice {
  value: number;
  label: string;
}

const INK_COLORS: ColorChoice[] = [
  { value: 'ink.default', label: 'Black' },
  { value: 'ink.blue', label: 'Blue' },
  { value: 'ink.red', label: 'Red' },
  { value: 'ink.green', label: 'Green' },
  { value: 'ink.orange', label: 'Orange' },
];

/** The colors and sizes offered for each styled tool. Sizes are world units. */
export const TOOL_CHOICES: Record<StyledTool, { colors: ColorChoice[]; sizes: SizeChoice[] }> = {
  pen: { colors: INK_COLORS, sizes: sizes(2.5, 4, 7) },
  highlighter: {
    colors: [
      { value: 'ink.highlight-yellow', label: 'Yellow' },
      { value: 'ink.highlight-green', label: 'Green' },
      { value: 'ink.highlight-pink', label: 'Pink' },
    ],
    sizes: sizes(12, 20, 32),
  },
  text: { colors: INK_COLORS, sizes: sizes(16, 20, 28) },
};

export interface ToolState {
  tool: ToolName;
  styles: Record<StyledTool, ToolStyle>;
  /** Whether one finger draws. When off, fingers only pan and zoom. */
  fingerDrawing: boolean;
  /** Whether holding the tip still at the end of a rough stroke turns it into a clean shape. */
  holdForShapes: boolean;
  /** Whether this device has ever used a pen here. */
  penSeen: boolean;
  /** Whether a pen here has reported real pressure, which not every pen can. */
  penHasPressure: boolean;
  setTool(tool: ToolName): void;
  setStyle(tool: StyledTool, patch: Partial<ToolStyle>): void;
  setFingerDrawing(enabled: boolean): void;
  setHoldForShapes(enabled: boolean): void;
  /**
   * Palm rejection: the first pen contact turns finger drawing off, so a resting hand never
   * leaves marks. The user can still turn it back on explicitly afterwards.
   */
  notePen(pressure: number): void;
}

export const useToolStore = create<ToolState>()(
  persist(
    (set, get) => ({
      tool: 'pen',
      styles: {
        pen: { color: 'ink.default', size: 2.5 },
        highlighter: { color: 'ink.highlight-yellow', size: 20 },
        text: { color: 'ink.default', size: 20 },
      },
      fingerDrawing: true,
      holdForShapes: true,
      penSeen: false,
      penHasPressure: false,

      setTool: (tool) => set({ tool }),
      setStyle: (tool, patch) =>
        set(({ styles }) => ({ styles: { ...styles, [tool]: { ...styles[tool], ...patch } } })),
      setFingerDrawing: (fingerDrawing) => set({ fingerDrawing }),
      setHoldForShapes: (holdForShapes) => set({ holdForShapes }),
      notePen: (pressure) => {
        const { penSeen, penHasPressure } = get();
        if (!penSeen) set({ penSeen: true, fingerDrawing: false });
        // Exactly one half stands for "unknown" on devices without a pressure sensor.
        if (!penHasPressure && pressure > 0 && pressure !== 0.5) set({ penHasPressure: true });
      },
    }),
    {
      name: 'innki.canvas-tools',
      version: 1,
      storage: quietStorage,
      partialize: ({ styles, fingerDrawing, holdForShapes, penSeen, penHasPressure }) => ({
        styles,
        fingerDrawing,
        holdForShapes,
        penSeen,
        penHasPressure,
      }),
    },
  ),
);

export function isStyledTool(tool: ToolName): tool is StyledTool {
  return tool in TOOL_CHOICES;
}

function sizes(small: number, medium: number, large: number): SizeChoice[] {
  return [
    { value: small, label: 'Small' },
    { value: medium, label: 'Medium' },
    { value: large, label: 'Large' },
  ];
}
