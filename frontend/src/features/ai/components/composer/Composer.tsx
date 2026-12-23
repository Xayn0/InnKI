import { useCanvasStatus } from '../../hooks/useCanvasStatus';
import { isDocument } from '../../proposals/PendingProposal';
import type { AgentMode } from '../../protocol';
import { runAssistant, stopAssistant } from '../../run/runAssistant';
import { updateSession, useIsRunning, useSession } from '../../state/assistantStore';
import { openAssistantSettings } from '../../state/settingsDialogStore';
import { useSettingsStore } from '../../state/settingsStore';
import { AskField } from './AskField';
import { ContextChip } from './ContextChip';
import { ModelPicker } from './ModelPicker';
import { ModeSwitch } from './ModeSwitch';
import { QuickActions } from './QuickActions';

interface ComposerProps {
  documentId: string;
  documentTitle: string;
}

/** The box to ask in, with what the question is about and how it will be answered. */
export function Composer({ documentId, documentTitle }: ComposerProps) {
  const draft = useSession(documentId, (session) => session.draft);
  const hasPendingBar = useSession(documentId, ({ pending }) => !pending.every(isDocument));
  const isRunning = useIsRunning(documentId);
  const mode = useSettingsStore((state) => state.mode);
  const canvas = useCanvasStatus(documentId);

  const setDraft = (text: string) => updateSession(documentId, { draft: text });
  const send = () => {
    setDraft('');
    void runAssistant({ documentId, documentTitle, instruction: draft.trim() });
  };
  const runAction = (instruction: string, actionMode?: AgentMode) =>
    void runAssistant({ documentId, documentTitle, instruction, mode: actionMode });

  return (
    <div className="flex flex-col gap-2 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      {/* Pending changes come first: their bar takes the place of the quick actions. */}
      {!hasPendingBar && (
        <QuickActions
          onRun={runAction}
          hasSelection={canvas === 'selection'}
          disabled={isRunning || !hasContent(canvas)}
        />
      )}
      <AskField
        value={draft}
        onChange={setDraft}
        onSend={send}
        onStop={() => stopAssistant(documentId)}
        isRunning={isRunning}
        placeholder={mode === 'agent' ? 'Ask, or say what to write' : 'Ask about your notes'}
        header={<ContextChip status={canvas} />}
        footer={
          <>
            <ModeSwitch />
            <ModelPicker onConnect={openAssistantSettings} />
          </>
        }
      />
    </div>
  );
}

function hasContent(status: ReturnType<typeof useCanvasStatus>): boolean {
  return status === 'content' || status === 'selection';
}
