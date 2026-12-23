/**
 * Creates the documents that the assistant proposes. Documents belong to the workspace, so it
 * supplies the function that does it (dependency inversion), once when the app starts.
 */
import type { AnswerStyle, DocumentSection } from '../protocol';

export interface NewDocument {
  /** How the user wants its sections: by hand, or typeset. */
  style: AnswerStyle;
  title: string;
  sections: readonly DocumentSection[];
}

export interface DocumentOrigin {
  /** The document that the user was asking about. The new one belongs next to it. */
  documentId: string;
  /** Created by auto-accept, so nobody is waiting for it to open. */
  isAutomatic: boolean;
}

/** Resolves to false when it failed, after telling the user why. */
export type CreateDocument = (document: NewDocument, origin: DocumentOrigin) => Promise<boolean>;

let creator: CreateDocument | null = null;

export function setDocumentCreator(create: CreateDocument): void {
  creator = create;
}

export async function createDocument(
  document: NewDocument,
  origin: DocumentOrigin,
): Promise<boolean> {
  return (await creator?.(document, origin)) ?? false;
}
