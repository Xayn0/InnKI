import { useRichText } from '@/features/blocks';
import { inkCssColor } from '../engine/palette';
import type { TextElement } from '../model/types';
import { renderTextHtml, textStyle } from '../text/textMarkup';

interface TextViewProps {
  element: TextElement;

  onPage: boolean;
}

export function TextView({ element, onPage }: TextViewProps) {
  const richText = useRichText();
  return (
    <div
      style={{ ...textStyle(element.fontSize), color: inkCssColor(element.color, onPage) }}

      dangerouslySetInnerHTML={{ __html: renderTextHtml(element.text, richText) }}
    />
  );
}
