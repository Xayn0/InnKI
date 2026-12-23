import { useState } from 'react';
import { ChevronDown, Settings, SquarePen } from 'lucide-react';
import { ConfirmDialog, IconButton, Popover, PopoverContent, PopoverTrigger } from '@/shared/ui';
import { startNewThread } from '../../run/runAssistant';
import { useSession } from '../../state/assistantStore';
import { openAssistantSettings } from '../../state/settingsDialogStore';
import { deleteThread, openThread, useThreads, type ThreadSummary } from '../../state/threads';
import { ConversationList } from './ConversationList';

/** The open conversation by its title, which leads to the earlier ones, and the button for a new one. */
export function PanelHeader({ documentId }: { documentId: string | null }) {
  return (
    // The button that closes the panel lies in its corner, so the header leaves that free.
    <header className="flex h-10 shrink-0 items-center gap-0.5 pr-(--panel-toggle-right) pl-1.5 pointer-coarse:h-12">
      <h2 className="mr-auto min-w-0 text-sm font-medium">
        {documentId !== null && <ConversationPicker documentId={documentId} />}
      </h2>
      {documentId !== null && <NewConversationButton documentId={documentId} />}
      <IconButton label="Assistant settings" onClick={openAssistantSettings}>
        <Settings />
      </IconButton>
    </header>
  );
}

function ConversationPicker({ documentId }: { documentId: string }) {
  const { threads, activeId } = useThreads(documentId);
  const [isOpen, setIsOpen] = useState(false);
  const [toDelete, setToDelete] = useState<ThreadSummary | null>(null);
  const title = threads.find(({ id }) => id === activeId)?.title ?? 'New conversation';
  if (threads.length === 0) return <span className="block truncate px-1.5">{title}</span>;

  return (
    <>
      <Popover open={isOpen} onOpenChange={setIsOpen}>
        <PopoverTrigger
          title={title}
          className="pressable flex h-7 max-w-full items-center gap-1 rounded-md px-1.5 hover:bg-surface-hover data-[state=open]:bg-surface-active pointer-coarse:h-10"
        >
          <span className="sr-only">Conversations: </span>
          <span className="truncate">{title}</span>
          <ChevronDown aria-hidden className="size-3.5 shrink-0 text-fg-muted" />
        </PopoverTrigger>
        <PopoverContent align="start" aria-label="Conversations" className="w-76 p-1">
          <ConversationList
            threads={threads}
            activeId={activeId}
            onOpen={(id) => {
              openThread(documentId, id);
              setIsOpen(false);
            }}
            onDelete={(thread) => {
              setToDelete(thread);
              setIsOpen(false);
            }}
          />
        </PopoverContent>
      </Popover>
      <ConfirmDialog
        open={toDelete !== null}
        onOpenChange={() => setToDelete(null)}
        title="Delete this conversation?"
        description={
          toDelete && `“${toDelete.title}” cannot be restored. The canvas stays as it is.`
        }
        confirmLabel="Delete"
        tone="danger"
        onConfirm={() => toDelete && deleteThread(documentId, toDelete.id)}
      />
    </>
  );
}

function NewConversationButton({ documentId }: { documentId: string }) {
  const isEmpty = useSession(documentId, ({ thread }) => thread.length === 0);
  return (
    <IconButton
      label="New conversation"
      disabled={isEmpty}
      onClick={() => startNewThread(documentId)}
    >
      <SquarePen />
    </IconButton>
  );
}
