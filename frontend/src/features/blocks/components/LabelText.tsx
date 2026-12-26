import { Markdown } from './Markdown';

export function LabelText({ children }: { children: string }) {
  return children.includes('$') ? <Markdown>{children}</Markdown> : children;
}
