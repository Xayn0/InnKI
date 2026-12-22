/** Opens the system's file picker for PDFs. Call it directly from a click or key press. */
export function pickPdfFiles(onPick: (files: File[]) => void): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'application/pdf,.pdf';
  input.multiple = true;
  input.addEventListener('change', () => {
    input.remove();
    onPick([...(input.files ?? [])]);
  });
  input.addEventListener('cancel', () => input.remove());
  // Safari on iPad drops the change event of an input that is not part of the page.
  input.hidden = true;
  document.body.append(input);
  input.click();
}
