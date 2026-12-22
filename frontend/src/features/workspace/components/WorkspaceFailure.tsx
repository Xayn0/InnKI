import { Button, EmptyState } from '@/shared/ui';
import { connectWorkspace } from '../lifecycle/connectWorkspace';

/** Replaces the app window when the list of documents cannot be loaded. */
export function WorkspaceFailure() {
  return (
    <main className="flex h-dvh items-center justify-center">
      <EmptyState
        title="Your documents could not be loaded"
        description="Check your connection. In a private window, the browser may also block saving."
      >
        <Button variant="primary" onClick={() => void connectWorkspace()}>
          Try again
        </Button>
      </EmptyState>
    </main>
  );
}
