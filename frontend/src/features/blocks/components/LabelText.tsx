import { Markdown } from './Markdown';

/** Titles and legend entries: plain text, unless the model put a $formula$ in it. */
export function LabelText({ children }: { children: string }) {
  return children.includes('$') ? <Markdown>{children}</Markdown> : children;
}
