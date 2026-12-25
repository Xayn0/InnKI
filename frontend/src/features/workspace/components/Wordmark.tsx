import { cn } from '@/shared/lib/cn';

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn('flex min-w-0 items-center gap-2', className)}>
      <img
        src={`${import.meta.env.BASE_URL}logo.svg`}
        alt=""
        width={20}
        height={20}
        className="rounded-sm"
      />
      <span translate="no" className="font-semibold">
        InnKI
      </span>
    </span>
  );
}
