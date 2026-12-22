/**
 * The places that show a document's answers right now: the panel's thread and the ask popover.
 * The panel can be mounted but hidden, so visibility is checked on the elements themselves.
 */
const views = new Map<HTMLElement, string>();

/** Registers an element that shows the answers of a document. Returns the way to undo that. */
export function registerAnswerView(documentId: string, element: HTMLElement): () => void {
  views.set(element, documentId);
  return () => views.delete(element);
}

export function isAnswerVisible(documentId: string): boolean {
  return [...views].some(
    ([element, shownDocument]) =>
      shownDocument === documentId &&
      element.closest('[inert]') === null &&
      element.checkVisibility({ visibilityProperty: true }),
  );
}
