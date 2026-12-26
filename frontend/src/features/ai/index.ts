/** Public API of the AI assistant feature. See ARCHITECTURE.md §3.3. */
export type * from './protocol';

export { AssistantPanel, type AssistantPanelProps } from './components/panel/AssistantPanel';
export { ProposalActions } from './components/canvas/ProposalActions';
export { InlineAskPopover, type InlineAskPopoverProps } from './components/canvas/InlineAskPopover';
export { AssistantNotice } from './components/AssistantNotice';
export { NoteAccess } from './components/NoteAccess';
export { AssistantSettings } from './components/settings/AssistantSettings';
export { useAssistantStatus } from './hooks/useAssistantStatus';

/** Call once on app boot: finishes "Connect OpenRouter" when the user returns from there. */
export { completeOpenRouterConnection } from './openrouter/connectOpenRouter';

/** For making room for a change that the assistant has put on the canvas. */
export { onChangePlaced } from './run/changePlaced';
export { onBeforeDestructiveAccept } from './run/pendingChanges';

/** For creating the documents that the assistant proposes. */
export {
  setDocumentCreator,
  type CreateDocument,
  type DocumentOrigin,
  type NewDocument,
} from './run/documentCreator';

/** For using other documents in a question. */
export { setNoteLibrary, type NoteLibrary, type OtherNote } from './run/noteLibrary';
export { forgetDocument } from './run/runAssistant';

/* Thread persistence, used by the workspace's document sessions. */
export { getThread, hydrateThread, subscribeToThread } from './state/assistantStore';
