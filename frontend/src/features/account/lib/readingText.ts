/**
 * What users agree to when they let the developer read their notes. The answer is stored with the number
 * of this wording.
 *
 * When the wording changes, raise the number here and in the view admin.shared_notes (a new migration).
 * Everyone is asked again, and until then the older answers do not count.
 */
export const READING_TEXT_VERSION = 1;

export const READING_TEXT = [
  'InnKI is an early test version. If you allow it, its developer may read all your documents and your conversations with the assistant, to find problems and improve InnKI.',
  'The developer does not train AI with them. PDFs and pictures that you uploaded are not included. InnKI works the same either way, and you can change your answer at any time in the settings, under Account.',
] as const;
