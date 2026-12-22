/** Why a file could not be imported. `message` is written for the user and can be shown as is. */
export type PdfImportErrorCode = 'not-a-pdf' | 'password-protected' | 'corrupt' | 'unavailable';

const MESSAGES: Record<PdfImportErrorCode, string> = {
  'not-a-pdf': 'This file is not a PDF.',
  'password-protected':
    'This PDF is password-protected. Save a copy without the password and import that one.',
  corrupt: 'This PDF is damaged and cannot be opened.',
  unavailable: 'The PDF reader could not be loaded. Check your connection and try again.',
};

export class PdfImportError extends Error {
  readonly code: PdfImportErrorCode;

  constructor(code: PdfImportErrorCode, options?: ErrorOptions) {
    super(MESSAGES[code], options);
    this.name = 'PdfImportError';
    this.code = code;
  }
}
