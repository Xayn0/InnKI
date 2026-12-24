import { useToolStore } from '@/features/canvas';
import { SettingsRow, Switch } from '@/shared/ui';
import { DefinitionTable } from './DefinitionTable';
import { PenTest } from './PenTest';

const GESTURES = [
  { label: 'Move around', value: 'Drag with two fingers' },
  { label: 'Zoom', value: 'Pinch' },
  { label: 'Undo', value: 'Tap with two fingers' },
  { label: 'Redo', value: 'Tap with three fingers' },
  { label: 'Erase', value: 'Hold the pen’s eraser button, or use its eraser end' },
  { label: 'Select', value: 'Hold the pen’s other button and circle things' },
  { label: 'Clean shape', value: 'Draw a line, arrow or shape and hold at the end' },
];

export function PenSettings() {
  const fingerDrawing = useToolStore((s) => s.fingerDrawing);
  const setFingerDrawing = useToolStore((s) => s.setFingerDrawing);
  const holdForShapes = useToolStore((s) => s.holdForShapes);
  const setHoldForShapes = useToolStore((s) => s.setHoldForShapes);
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
      <SettingsRow
        title="Hold for clean shapes"
        description="Draw a rough line, arrow, rectangle, triangle or ellipse and hold at the end to straighten it."
      >
        <Switch
          aria-label="Hold for clean shapes"
          checked={holdForShapes}
          onCheckedChange={setHoldForShapes}
        />
      </SettingsRow>
      <PenTest />
      <DefinitionTable title="Gestures" rows={GESTURES} />
    </>
  );
}
