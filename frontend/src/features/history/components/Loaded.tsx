/** Shows something as soon as it is loaded, and until then how that is going. */
import type { ReactNode } from 'react';
import { Button, EmptyState, Spinner } from '@/shared/ui';
import type { LoadState } from '../model/loadState';

interface LoadedProps<T> {
  state: LoadState<T>;
  /** Read out while it is loading. */
  loadingLabel: string;
  failureTitle: string;
  onRetry: () => void;
  children: (value: T) => ReactNode;
}

export function Loaded<T>({
  state,
  loadingLabel,
  failureTitle,
  onRetry,
  children,
}: LoadedProps<T>) {
  switch (state.status) {
    case 'loading':
      return (
        <div className="flex flex-1 items-center justify-center">
          <Spinner label={loadingLabel} />
        </div>
      );
    case 'failed':
      return (
        <EmptyState
          className="flex-1 justify-center"
          title={failureTitle}
          description={state.message}
        >
          <Button onClick={onRetry}>Try again</Button>
        </EmptyState>
      );
    case 'ready':
      return children(state.value);
  }
}
