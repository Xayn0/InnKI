import { useState } from 'react';
import { cn } from '@/shared/lib/cn';

interface AvatarProps {
  name: string;
  url: string | null;
  className?: string;
}

export function Avatar({ name, url, className }: AvatarProps) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  if (url && url !== failedUrl) {
    return (
      <img
        src={url}
        alt=""
        width={40}
        height={40}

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
