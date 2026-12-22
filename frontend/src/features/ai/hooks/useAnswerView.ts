import { useEffect, type RefObject } from 'react';
import { registerAnswerView } from '../run/answerViews';

/** Declares that an element shows this document's answers, so they need no extra notice. */
export function useAnswerView(documentId: string, ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    if (ref.current) return registerAnswerView(documentId, ref.current);
  }, [documentId, ref]);
}
