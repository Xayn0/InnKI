import { cn } from '@/shared/lib/cn';
import { useRichText } from '../richText/loadRichText';

export interface MarkdownProps {
  children: string;

  minScale?: number;
  className?: string;
}

export function Markdown(props: MarkdownProps) {
  const richText = useRichText();
  if (richText) return <richText.MarkdownRenderer {...props} />;
  return (
    <div className={cn('wrap-anywhere whitespace-pre-wrap', props.className)}>{props.children}</div>
  );
}
