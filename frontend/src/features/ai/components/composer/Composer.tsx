import { useCanvasStatus } from '../../hooks/useCanvasStatus';
import { isDocument } from '../../proposals/PendingProposal';
import type { AgentMode } from '../../protocol';
import { runAssistant, stopAssistant } from '../../run/runAssistant';
import { updateSession, useIsRunning, useSession } from '../../state/assistantStore';
import { afterNotice } from '../../state/noticeStore';
import { openAssistantSettings } from '../../state/settingsDialogStore';
import { useSettingsStore } from '../../state/settingsStore';
import { AnswerStyleMenu } from './AnswerStyleMenu';
import { AskField } from './AskField';
import { ModelPicker } from './ModelPicker';
import { ModeSwitch } from './ModeSwitch';
import { QuickActions } from './QuickActions';
import { ScopeMenu } from './ScopeMenu';

interface ComposerProps {
  documentId: string;
  documentTitle: string;
  isPdf: boolean;
}

/** The box to ask in, with what the question is about and how it will be answered. */
export function Composer({ documentId, documentTitle, isPdf }: ComposerProps) {
  const draft = useSession(documentId, (session) => session.draft);
  const hasPendingBar = useSession(documentId, ({ pending }) => !pending.every(isDocument));
  const isRunning = useIsRunning(documentId);
  const mode = useSettingsStore((state) => state.mode);
  const canvas = useCanvasStatus(documentId);
  const hasSelection = canvas === 'selection';

  const setDraft = (text: string) => updateSession(documentId, { draft: text });
  const send = () =>
    afterNotice(() => {
      setDraft('');
      void runAssistant({ documentId, documentTitle, instruction: draft.trim() });
    });
  const runAction = (instruction: string, actionMode?: AgentMode) =>
    afterNotice(
      () => void runAssistant({ documentId, documentTitle, instruction, mode: actionMode }),
    );

  return (
    <div className="flex flex-col gap-2 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
      {/* Pending changes come first: their bar takes the place of the quick actions. */}
      {!hasPendingBar && (
        <QuickActions
          onRun={runAction}
          isPdf={isPdf}
          hasSelection={hasSelection}
          disabled={isRunning || !(hasSelection || canvas === 'content')}
        />
      )}
      <AskField
        documentId={documentId}
        value={draft}
        onChange={setDraft}
        onSend={send}
        onStop={() => stopAssistant(documentId)}
        isRunning={isRunning}
        placeholder={placeholderFor({ hasSelection, isPdf, mode })}
        header={
          <>
            <ScopeMenu hasSelection={hasSelection} isPdf={isPdf} />
            {mode === 'agent' && <AnswerStyleMenu />}
          </>
        }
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

interface Subject {
  hasSelection: boolean;
  isPdf: boolean;
  mode: AgentMode;
}

function placeholderFor({ hasSelection, isPdf, mode }: Subject): string {
  if (hasSelection) return 'Ask about the selection';
  if (isPdf) return 'Ask about this page';
  return mode === 'agent' ? 'Ask, or say what to write' : 'Ask about your notes';
}
