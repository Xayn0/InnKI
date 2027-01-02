import { useRichText } from '@/features/blocks';
import { inkCssColor } from '../engine/palette';
import type { TextElement } from '../model/types';
import { MAX_TEXT_WIDTH, renderTextHtml, TEXT_CONTENT_CLASS, textStyle } from '../text/textMarkup';

interface TextViewProps {
  element: TextElement;

  onPage: boolean;
}

export function TextView({ element, onPage }: TextViewProps) {
  const richText = useRichText();
  return (
    <div
      className={TEXT_CONTENT_CLASS}
      style={{
        ...textStyle(element.fontSize),
        maxWidth: `${Math.max(MAX_TEXT_WIDTH, Math.ceil(element.width))}px`,
        color: inkCssColor(element.color, onPage),
      }}
      dangerouslySetInnerHTML={{ __html: renderTextHtml(element.text, richText) }}
    />
  );
}
