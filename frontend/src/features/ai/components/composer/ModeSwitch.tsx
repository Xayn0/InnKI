import { SegmentedControl } from '@/shared/ui';
import { useSettingsStore } from '../../state/settingsStore';

const MODES = [
  { value: 'agent', label: 'Write' },
  { value: 'ask', label: 'Ask' },
] as const;

/** Whether the assistant may write on the canvas, or only answers in the chat. */
export function ModeSwitch() {
  const mode = useSettingsStore((state) => state.mode);
  const setMode = useSettingsStore((state) => state.setMode);
  return (
    <SegmentedControl
      label="Mode"
      options={MODES}
      value={mode}
      onValueChange={setMode}
      className="shrink-0"
    />
  );
}
