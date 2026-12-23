import { useState } from 'react';
import { cn } from '@/shared/lib/cn';

interface AvatarProps {
  /** Its first letter stands in for a missing picture. */
  name: string;
  url: string | null;
  className?: string;
}

/** Decorative: the name or email is always next to it. */
export function Avatar({ name, url, className }: AvatarProps) {
  // Offline, for example. Remembered per address, so that another picture gets its own try.
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  if (url && url !== failedUrl) {
    return (
      <img
        src={url}
        alt=""
        width={40}
        height={40}
        // Google refuses pictures to pages that say where they are.
        referrerPolicy="no-referrer"
        onError={() => setFailedUrl(url)}
        className={cn('size-6 shrink-0 rounded-full object-cover', className)}
      />
    );
  }
  return (
    <span
      aria-hidden
      className={cn(
        'flex size-6 shrink-0 items-center justify-center rounded-full bg-surface-active text-xs font-semibold text-fg-muted',
        className,
      )}
    >
      {name.charAt(0).toUpperCase()}
    </span>
  );
}
