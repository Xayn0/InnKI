import { isIos } from './platform';

interface FilePickerOptions {
  /** File types and extensions, as in the `accept` attribute. */
  accept: string;
  multiple?: boolean;
}

/** Opens the system's file picker. Call it directly from a click or key press. */
export function pickFiles(
  { accept, multiple = false }: FilePickerOptions,
  onPick: (files: File[]) => void,
): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = accept;
  input.multiple = multiple;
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

/**
 * The `accept` list for extensions such as `.innki` and `.one`, which iOS does not know: it greys
 * those files out (WebKit bug 279606). There the picker offers every file, and what is picked is
 * checked anyway.
 */
export function acceptUnknownExtensions(accept: string): string {
  return isIos() ? '' : accept;
}
