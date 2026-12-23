import { cn } from '@/shared/lib/cn';
import { useRichText } from '../richText/loadRichText';

export interface MarkdownProps {
  children: string;
  /** How far wide formulas and tables may shrink before they scroll instead. */
  minScale?: number;
  className?: string;
}

/** Markdown with math and tables. Plain text until the renderers are loaded. */
export function Markdown(props: MarkdownProps) {
  const richText = useRichText();
  if (richText) return <richText.MarkdownRenderer {...props} />;
  return (
    <div className={cn('wrap-anywhere whitespace-pre-wrap', props.className)}>{props.children}</div>
  );
}
