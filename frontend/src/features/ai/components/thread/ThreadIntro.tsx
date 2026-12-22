import { EXAMPLES } from '../../lib/quickActions';
import { updateSession } from '../../state/assistantStore';

/** The empty thread. A tap on an example puts it into the text field, ready to adapt. */
export function ThreadIntro({ documentId }: { documentId: string }) {
  return (
    <div className="pt-1 text-sm">
      <p className="px-2 text-pretty text-fg-muted">
        Write on the canvas, then ask. The result appears next to your work, and you decide whether
        it stays.
      </p>
      <h3 className="mt-5 mb-1 px-2 font-medium">Things to ask</h3>
      <ul>
        {EXAMPLES.map(({ ask, subject }) => (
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
