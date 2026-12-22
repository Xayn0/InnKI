import type { ReactNode } from 'react';
import { Switch } from '@/shared/ui';
import { useLoadAssistantAccount } from '../../hooks/useAssistantAccount';
import { useSettingsStore } from '../../state/settingsStore';
import { ModelPicker } from '../composer/ModelPicker';
import { OwnAccount } from './OwnAccount';

/** The assistant section of the settings: model, auto-accept and the user's own AI account. */
export function AssistantSettings() {
  useLoadAssistantAccount();
  const autoAccept = useSettingsStore((state) => state.autoAccept);
  const setAutoAccept = useSettingsStore((state) => state.setAutoAccept);
  return (
    <div className="flex flex-col gap-5 text-sm">
      <SettingRow title="Model" description="Auto uses the best model that is available.">
        <ModelPicker />
      </SettingRow>
      <SettingRow
        title="Accept changes automatically"
        description="Results go straight onto the canvas. You can still undo each one."
      >
        <Switch
          aria-label="Accept changes automatically"
          checked={autoAccept}
          onCheckedChange={setAutoAccept}
        />
      </SettingRow>
      <OwnAccount />
    </div>
  );
}

interface SettingRowProps {
  title: string;
  description: string;
  children: ReactNode;
}

function SettingRow({ title, description, children }: SettingRowProps) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0">
        <p className="font-medium">{title}</p>
        <p className="mt-0.5 text-pretty text-fg-muted">{description}</p>
      </div>
      {children}
    </div>
  );
}
