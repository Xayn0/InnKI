import { useToolStore } from '@/features/canvas';
import { Switch } from '@/shared/ui';
import { DefinitionTable } from './DefinitionTable';
import { SettingsRow } from './SettingsRow';

const GESTURES = [
  { label: 'Move around', value: 'Drag with two fingers' },
  { label: 'Zoom', value: 'Pinch' },
  { label: 'Undo', value: 'Tap with two fingers' },
  { label: 'Redo', value: 'Tap with three fingers' },
  { label: 'Erase', value: 'Pen’s eraser end or side button' },
];

export function PenSettings() {
  const fingerDrawing = useToolStore((s) => s.fingerDrawing);
  const setFingerDrawing = useToolStore((s) => s.setFingerDrawing);
  return (
    <>
      <SettingsRow
        title="Draw with finger"
        description="Turns off by itself once you use a pen, so that a resting hand leaves no marks. One finger then moves the canvas."
      >
        <Switch
          aria-label="Draw with finger"
          checked={fingerDrawing}
          onCheckedChange={setFingerDrawing}
        />
      </SettingsRow>
      <DefinitionTable title="Gestures" rows={GESTURES} />
    </>
  );
}
