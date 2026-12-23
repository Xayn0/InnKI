/** What people ask about a PDF, in place of the suggestions for a canvas in lib/quickActions.ts. */
import type { EXAMPLES, QuickAction } from '../../lib/quickActions';

export const PDF_ACTIONS: readonly QuickAction[] = [
  {
    label: 'Explain',
    instruction: 'Explain this page.',
    selectionInstruction: 'Explain this.',
    mode: 'ask',
  },
  {
    label: 'Summarize',
    instruction: 'Summarize this page.',
    selectionInstruction: 'Summarize this.',
    mode: 'ask',
  },
  { label: 'Solve', instruction: 'Solve the problem on this page.', mode: 'agent' },
  { label: 'Check my work', instruction: 'Check my work.', mode: 'agent' },
];

export const PDF_EXAMPLES: typeof EXAMPLES = [
  { ask: 'What is this page about?', subject: 'for a quick overview' },
  { ask: 'What does this formula mean?', subject: 'after circling it with the lasso' },
  { ask: 'Solve problem 1 next to it', subject: 'on a problem sheet' },
  { ask: 'Put a summary on a new canvas', subject: 'to keep beside the PDF' },
];
