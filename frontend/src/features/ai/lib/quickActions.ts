/** Common requests that need no typing. The instruction is also what the thread shows. */
import type { AgentMode } from '../protocol';

export interface QuickAction {
  label: string;
  instruction: string;
  /** For actions that otherwise cover the whole canvas: what to say about a selection. */
  selectionInstruction?: string;
  /** Overrides the chosen mode: an explanation always belongs in the chat. */
  mode?: AgentMode;
}

export const QUICK_ACTIONS: readonly QuickAction[] = [
  {
    label: 'Summarize',
    instruction: 'Summarize my notes.',
    selectionInstruction: 'Summarize this.',
    mode: 'ask',
  },
  {
    label: 'Clean up',
    instruction: 'Clean up my notes.',
    selectionInstruction: 'Clean this up.',
    mode: 'agent',
  },
  { label: 'Compute', instruction: 'Compute this.', mode: 'agent' },
  { label: 'Check my work', instruction: 'Check my work.', mode: 'agent' },
  { label: 'Next step', instruction: 'Write the next step.', mode: 'agent' },
  { label: 'Explain', instruction: 'Explain this.', mode: 'ask' },
];

/** Shown while a thread is empty, to teach what the assistant can do. */
export const EXAMPLES: readonly { ask: string; subject: string }[] = [
  { ask: 'Put a summary of my notes on a new canvas', subject: 'for a long page of notes' },
  { ask: 'Clean up my handwriting', subject: 'to replace it with typeset text and formulas' },
  { ask: 'List all subsets of S', subject: 'for a set like S = {1, 2, 3, 4}' },
  { ask: 'Write its adjacency matrix', subject: 'for a graph you drew' },
  { ask: 'Check my work', subject: 'for a few lines of algebra' },
];
