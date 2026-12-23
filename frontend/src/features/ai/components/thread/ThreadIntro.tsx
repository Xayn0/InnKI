import { EXAMPLES } from '../../lib/quickActions';
import { updateSession } from '../../state/assistantStore';
import { PDF_EXAMPLES } from '../composer/pdfSuggestions';

interface ThreadIntroProps {
  documentId: string;
  isPdf: boolean;
}

/** The empty thread. A tap on an example puts it into the text field, ready to adapt. */
export function ThreadIntro({ documentId, isPdf }: ThreadIntroProps) {
  return (
    <div className="pt-1 text-sm">
      <p className="px-2 text-pretty text-fg-muted">
        {isPdf
          ? 'Ask about the page you are reading, and what you wrote on it. Results can go right beside it.'
          : 'Ask about what you wrote, or say what to add. Results appear next to your work, and you decide what stays.'}
      </p>
      <h3 className="mt-5 mb-1 px-2 font-medium">Things to ask</h3>
      <ul>
        {(isPdf ? PDF_EXAMPLES : EXAMPLES).map(({ ask, subject }) => (
          <li key={ask}>
            <button
              type="button"
              onClick={() => updateSession(documentId, { draft: ask })}
              className="pressable w-full rounded-md px-2 py-1.5 text-left hover:bg-surface-hover pointer-coarse:py-2.5"
            >
              {ask}
              <span className="block text-xs text-fg-muted">{subject}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
