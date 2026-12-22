import { useCanvasStatus } from '../../hooks/useCanvasStatus';
import type { QuickAction } from '../../lib/quickActions';
import { runAssistant, stopAssistant } from '../../run/runAssistant';
import { selectSession, updateSession, useAssistantStore } from '../../state/assistantStore';
import { useSettingsStore } from '../../state/settingsStore';
import { runningAnswer } from '../../state/thread';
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
  const draft = useAssistantStore((state) => selectSession(documentId)(state).draft);
  const isRunning = useAssistantStore(
    (state) => runningAnswer(selectSession(documentId)(state).thread) !== null,
  );
  const mode = useSettingsStore((state) => state.mode);
  const canvas = useCanvasStatus(documentId);

  const setDraft = (text: string) => updateSession(documentId, { draft: text });
  const send = () => {
    setDraft('');
    void runAssistant({ documentId, documentTitle, instruction: draft.trim() });
  };
  const runAction = ({ instruction, mode: actionMode }: QuickAction) =>
    void runAssistant({ documentId, documentTitle, instruction, mode: actionMode });

  return (
    <div className="flex shrink-0 flex-col gap-2 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      <QuickActions onRun={runAction} disabled={isRunning || !hasContent(canvas)} />
      <AskField
        value={draft}
        onChange={setDraft}
        onSend={send}
        onStop={() => stopAssistant(documentId)}
        isRunning={isRunning}
        placeholder={mode === 'agent' ? 'What should appear on the canvas?' : 'Ask a question'}
        header={<ContextChip status={canvas} />}
        footer={
          <>
            <ModeSwitch />
            <ModelPicker />
          </>
        }
      />
    </div>
  );
}

function hasContent(status: ReturnType<typeof useCanvasStatus>): boolean {
  return status === 'content' || status === 'selection';
}
