export type * from './protocol';

export { AssistantPanel, type AssistantPanelProps } from './components/panel/AssistantPanel';
export { ProposalActions } from './components/canvas/ProposalActions';
export { InlineAskPopover, type InlineAskPopoverProps } from './components/canvas/InlineAskPopover';
export { AssistantNotice } from './components/AssistantNotice';
export { ModelPicker, type ModelPickerProps } from './components/composer/ModelPicker';
export { NoteAccess } from './components/NoteAccess';
export { AssistantSettings } from './components/settings/AssistantSettings';
export { useAssistantStatus, useLoadAssistantAccount } from './hooks/assistantHooks';
export { postAiJson, streamAiSse, type AiJsonOptions, type AiSseOptions } from './api/aiTransport';

export { completeOpenRouterConnection } from './openrouter/connectOpenRouter';

export { onChangePlaced } from './run/runBridge';
export { onBeforeDestructiveAccept } from './run/pendingChanges';

export {
  setDocumentCreator,
  type CreateDocument,
  type DocumentOrigin,
  type NewDocument,
} from './run/runBridge';

export { setNoteLibrary, type NoteLibrary, type OtherNote } from './run/runBridge';
export { forgetDocument } from './run/runAssistant';

export { getThread, hydrateThread, subscribeToThread } from './state/assistantStore';
