/** The settings, one section at a time. Changes apply immediately, so there is nothing to save. */
import {
  CircleUser,
  Keyboard,
  MessageSquare,
  PenTool,
  SunMoon,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useRef, type ComponentType, type KeyboardEvent } from 'react';
import { env } from '@/config/env';
import { AssistantSettings } from '@/features/ai';
import { cn } from '@/shared/lib/cn';
import { Dialog, DialogContent } from '@/shared/ui';
import { useUiStore, type SettingsSection } from '../../state/uiStore';
import { AccountSettings } from './AccountSettings';
import { AppearanceSettings } from './AppearanceSettings';
import { PenSettings } from './PenSettings';
import { ShortcutSettings } from './ShortcutSettings';

interface Section {
  id: SettingsSection;
  label: string;
  icon: LucideIcon;
  Content: ComponentType;
}

const SECTIONS: readonly Section[] = [
  { id: 'appearance', label: 'Appearance', icon: SunMoon, Content: AppearanceSettings },
  { id: 'pen', label: 'Pen and touch', icon: PenTool, Content: PenSettings },
  { id: 'assistant', label: 'Assistant', icon: MessageSquare, Content: AssistantSettings },
  { id: 'account', label: 'Account', icon: CircleUser, Content: AccountSettings },
  { id: 'shortcuts', label: 'Shortcuts', icon: Keyboard, Content: ShortcutSettings },
];

interface SettingsDialogProps {
  section: SettingsSection;
  onClose: () => void;
}

export function SettingsDialog({ section, onClose }: SettingsDialogProps) {
  const openDialog = useUiStore((s) => s.openDialog);
  const select = (id: SettingsSection) => openDialog({ type: 'settings', section: id });
  const current = SECTIONS.find(({ id }) => id === section);

  // On phones, the tabs are one row that scrolls sideways.
  const tabsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const tab = tabsRef.current?.querySelector('[aria-selected=true]');
    tab?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [section]);

  const handleKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const index = SECTIONS.findIndex(({ id }) => id === section);
    const next = (index + step + SECTIONS.length) % SECTIONS.length;
    const target = SECTIONS[next];
    if (target) select(target.id);
    event.currentTarget.querySelectorAll<HTMLElement>('[role=tab]')[next]?.focus();
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent
        title="Settings"
        size="lg"
        className="top-[8dvh] flex h-[min(34rem,84dvh)] max-h-none flex-col overflow-hidden p-0 max-sm:top-[4dvh] max-sm:h-[92dvh] [&>div]:mt-3 [&>div]:min-h-0 [&>div]:flex-1 [&>h2]:px-5 [&>h2]:pt-4"
      >
        <div className="flex h-full max-sm:flex-col">
          <div className="flex shrink-0 flex-col justify-between sm:w-48">
            <div
              ref={tabsRef}
              role="tablist"
              aria-label="Settings sections"
              onKeyDown={handleKeyDown}
              className="flex gap-0.5 max-sm:overflow-x-auto max-sm:px-3 max-sm:pb-2 max-sm:[scrollbar-width:none] sm:flex-col sm:px-3"
            >
              {SECTIONS.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  id={`settings-tab-${id}`}
                  aria-selected={id === section}
                  aria-controls="settings-panel"
                  tabIndex={id === section ? 0 : -1}
                  onClick={() => select(id)}
                  className={cn(
                    'pressable flex h-8 shrink-0 items-center gap-2 rounded-md px-2 text-left whitespace-nowrap focus-visible:-outline-offset-2 pointer-coarse:h-10',
                    id === section
                      ? 'bg-surface-active font-medium text-fg'
                      : 'text-fg-muted hover:bg-surface-hover hover:text-fg',
                  )}
                >
                  <Icon aria-hidden className="size-4 shrink-0" />
                  {label}
                </button>
              ))}
            </div>
            <p className="px-5 pb-4 text-xs text-fg-muted max-sm:hidden">InnKI {env.appVersion}</p>
          </div>
          <div
            role="tabpanel"
            id="settings-panel"
            aria-labelledby={`settings-tab-${section}`}
            className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain border-border px-5 pt-1 pb-6 max-sm:border-t max-sm:pt-4 sm:border-l"
          >
            {current && <current.Content />}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
