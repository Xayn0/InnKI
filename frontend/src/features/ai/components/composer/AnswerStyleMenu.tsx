import { PenLine, Type } from 'lucide-react';
import type { AnswerStyle } from '../../protocol';
import { useSettingsStore } from '../../state/settingsStore';
import { ComposerMenu, type ComposerMenuOption } from './ComposerMenu';

const STYLES: readonly ComposerMenuOption<AnswerStyle>[] = [
  {
    value: 'handwriting',
    label: 'Handwriting',
    icon: PenLine,
    hint: 'Written in ink, like your own. You can erase and move it',
  },
  { value: 'typed', label: 'Typed', icon: Type, hint: 'Printed text, formulas and tables' },
];

/** How results look on the paper. */
export function AnswerStyleMenu() {
  const style = useSettingsStore((state) => state.answerStyle);
  const setStyle = useSettingsStore((state) => state.setAnswerStyle);
  return <ComposerMenu name="Results" options={STYLES} value={style} onValueChange={setStyle} />;
}
