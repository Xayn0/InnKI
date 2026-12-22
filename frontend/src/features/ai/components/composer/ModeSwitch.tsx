import { SegmentedControl } from '@/shared/ui';
import { useSettingsStore } from '../../state/settingsStore';

const MODES = [
  { value: 'agent', label: 'Agent' },
  { value: 'ask', label: 'Ask' },
] as const;

/** Agent writes on the canvas. Ask only answers in the chat. */
export function ModeSwitch() {
  const mode = useSettingsStore((state) => state.mode);
  const setMode = useSettingsStore((state) => state.setMode);
  return <SegmentedControl label="Mode" options={MODES} value={mode} onValueChange={setMode} />;
}
