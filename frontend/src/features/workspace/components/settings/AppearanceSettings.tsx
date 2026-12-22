import { Monitor, Moon, Sun } from 'lucide-react';
import { SegmentedControl, type SegmentedOption } from '@/shared/ui';
import { useThemeStore, type Theme } from '../../state/themeStore';
import { SettingsRow } from './SettingsRow';

const THEMES: readonly SegmentedOption<Theme>[] = [
  { value: 'light', label: 'Light', icon: <Sun /> },
  { value: 'dark', label: 'Dark', icon: <Moon /> },
  { value: 'system', label: 'System', icon: <Monitor /> },
];

export function AppearanceSettings() {
  const theme = useThemeStore((s) => s.theme);
  const setTheme = useThemeStore((s) => s.setTheme);
  return (
    <SettingsRow title="Theme" description="Paper and ink adapt, so your writing stays readable.">
      <SegmentedControl label="Theme" value={theme} onValueChange={setTheme} options={THEMES} />
    </SettingsRow>
  );
}
