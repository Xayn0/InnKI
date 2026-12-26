import { isIos } from './platform';

interface FilePickerOptions {
  accept: string;
  multiple?: boolean;
}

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

  input.hidden = true;
  document.body.append(input);
  input.click();
}

export function acceptUnknownExtensions(accept: string): string {
  return isIos() ? '' : accept;
}
