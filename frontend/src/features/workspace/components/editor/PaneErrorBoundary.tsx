/** Keeps a document that fails to render from taking the rest of the app down with it. */
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { Button, EmptyState } from '@/shared/ui';

interface PaneErrorBoundaryProps {
  children: ReactNode;
}

interface PaneErrorBoundaryState {
  hasError: boolean;
}

export class PaneErrorBoundary extends Component<PaneErrorBoundaryProps, PaneErrorBoundaryState> {
  override state: PaneErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): PaneErrorBoundaryState {
    return { hasError: true };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('An editor pane crashed', error, info.componentStack);
  }

  override render(): ReactNode {
    if (!this.state.hasError) return this.props.children;
    return (
      <EmptyState
        className="h-full justify-center"
        title="This document cannot be shown"
        description="Something in it broke the editor. Your work is still saved, and other documents are not affected."
      >
        <Button onClick={() => this.setState({ hasError: false })}>Try again</Button>
      </EmptyState>
    );
  }
}
