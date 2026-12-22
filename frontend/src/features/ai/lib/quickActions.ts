/** Common requests that need no typing. The instruction is also what the thread shows. */
import type { AgentMode } from '../protocol';

export interface QuickAction {
  label: string;
  instruction: string;
  /** Overrides the chosen mode: an explanation always belongs in the chat. */
  mode?: AgentMode;
}

export const QUICK_ACTIONS: readonly QuickAction[] = [
  { label: 'Compute', instruction: 'Compute this.', mode: 'agent' },
  { label: 'Check my work', instruction: 'Check my work.', mode: 'agent' },
  { label: 'Next step', instruction: 'Write the next step.', mode: 'agent' },
  { label: 'Explain', instruction: 'Explain this.', mode: 'ask' },
];

/** Shown while a thread is empty, to teach what the assistant can do. */
export const EXAMPLES: readonly { ask: string; subject: string }[] = [
  { ask: 'List all subsets of S', subject: 'for a set like S = {1, 2, 3, 4}' },
  { ask: 'Write its adjacency matrix', subject: 'for a graph you drew' },
  { ask: 'Compute f₁ to f₇ as a table', subject: 'for a recursive formula' },
  { ask: 'Check my work', subject: 'for a few lines of algebra' },
  { ask: 'Plot it from −5 to 5', subject: 'for a function' },
];
