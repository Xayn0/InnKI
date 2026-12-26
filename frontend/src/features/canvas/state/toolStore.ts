import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { quietStorage } from '@/shared/lib/storage';
import type { InkColor } from '../model/types';

export type ToolName = 'pen' | 'highlighter' | 'eraser' | 'lasso' | 'hand' | 'text';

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

  fingerDrawing: boolean;

  holdForShapes: boolean;

  penSeen: boolean;

  penHasPressure: boolean;
  setTool(tool: ToolName): void;
  setStyle(tool: StyledTool, patch: Partial<ToolStyle>): void;
  setFingerDrawing(enabled: boolean): void;
  setHoldForShapes(enabled: boolean): void;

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
