import { useState } from 'react';
import { FilePlus2 } from 'lucide-react';
import { Markdown } from '@/features/blocks';
import { Button } from '@/shared/ui';
import type { PendingDocument } from '../../proposals/PendingProposal';
import { acceptPending, rejectPending } from '../../run/pendingChanges';

interface ProposedDocumentProps {
  /** The document the assistant was asked about. */
  documentId: string;
  proposal: PendingDocument;
}

/** A new draft that the assistant has written, to read before it is created. */
export function ProposedDocument({ documentId, proposal }: ProposedDocumentProps) {
  const { id, title, sections } = proposal;
  const [isCreating, setIsCreating] = useState(false);
  const create = async () => {
    setIsCreating(true);
    await acceptPending(documentId, id);
    setIsCreating(false);
  };

  return (
    <article
      aria-label={`New draft: ${title}`}
      className="overflow-hidden rounded-lg border border-border-strong bg-surface-raised text-sm"
    >
      <header className="flex items-start gap-2 border-b border-border px-3 py-2">
        <FilePlus2 aria-hidden className="mt-0.5 size-4 shrink-0 text-fg-muted" />
        <h3 className="min-w-0">
          <span className="block text-xs text-fg-muted">New draft</span>
          <span className="block font-medium wrap-anywhere">{title}</span>
        </h3>
      </header>
      <div className="flex max-h-64 flex-col gap-3 overflow-y-auto px-3 py-2.5">
        {sections.map((section, index) => (
          // Sections have no id, and their order never changes.
          <section key={index}>
            {section.title && <h4 className="mb-1 font-medium">{section.title}</h4>}
            <Markdown>{section.markdown}</Markdown>
          </section>
        ))}
      </div>
      <footer className="flex justify-end gap-1.5 border-t border-border p-1.5">
        <Button
          size="sm"
          variant="ghost"
          disabled={isCreating}
          onClick={() => rejectPending(documentId, id)}
        >
          Discard
        </Button>
        <Button size="sm" variant="primary" loading={isCreating} onClick={() => void create()}>
          Create
        </Button>
      </footer>
    </article>
  );
}
