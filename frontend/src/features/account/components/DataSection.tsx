import { useState } from 'react';
import type { AuthUser } from '@/features/auth';
import { pickFiles } from '@/shared/lib/pickFiles';
import { Button, SettingsRow } from '@/shared/ui';
import { fetchUsage } from '../api/accountApi';
import { useProfile } from '../state/profileStore';
import { useReadingPermission } from '../state/readingPermissionStore';
import { useWaitlist } from '../state/waitlistStore';

/** Loaded when it is needed, because few people ever do. */
const loadArchiveActions = () => import('../archive/archiveActions');

interface DataSectionProps {
  /** Null for guests, who can download what is in this browser. */
  user: AuthUser | null;
  saveDocuments: () => Promise<unknown>;
}

/** Everything of the user in one file, and the way back into the app. */
export function DataSection({ user, saveDocuments }: DataSectionProps) {
  const profile = useProfile();
  const permission = useReadingPermission();
  const waitlist = useWaitlist();
  const [isBusy, setIsBusy] = useState(false);

  const whileBusy = async (task: () => Promise<void>) => {
    setIsBusy(true);
    try {
      await task();
    } finally {
      setIsBusy(false);
    }
  };

  const download = async () => {
    await saveDocuments();
    // The documents matter most, so the download does not fail with the usage.
    const usage = user && (await fetchUsage().catch(() => null));
    const { downloadArchive } = await loadArchiveActions();
    const answers = {
      developerMayRead: permission.status === 'ready' ? permission.value : null,
      onProWaitlistSince: waitlist.status === 'ready' ? waitlist.value : null,
    };
    await downloadArchive(user && { ...user, ...profile, usage, ...answers });
  };

  const open = () =>
    pickFiles({ accept: '.zip,application/zip' }, ([file]) => {
      if (file) void whileBusy(async () => (await loadArchiveActions()).openArchive(file));
    });

  return (
    <SettingsRow
      title="Your data"
      description="One file with all documents, PDFs and pictures. You can read it without InnKI, and open it here again."
    >
      <div className="flex flex-wrap gap-2">
        <Button loading={isBusy} onClick={() => void whileBusy(download)}>
          Download
        </Button>
        <Button variant="ghost" disabled={isBusy} onClick={open}>
          Open a download…
        </Button>
      </div>
    </SettingsRow>
  );
}
