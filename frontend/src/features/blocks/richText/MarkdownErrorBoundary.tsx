import { Component, type ReactNode } from 'react';

interface MarkdownErrorBoundaryProps {
  source: string;
  children: ReactNode;
}

interface MarkdownErrorBoundaryState {
  hasError: boolean;
  lastSource: string;
}

export class MarkdownErrorBoundary extends Component<
  MarkdownErrorBoundaryProps,
  MarkdownErrorBoundaryState
> {
  state: MarkdownErrorBoundaryState = { hasError: false, lastSource: this.props.source };

  static getDerivedStateFromError(): Pick<MarkdownErrorBoundaryState, 'hasError'> {
    return { hasError: true };
  }

  static getDerivedStateFromProps(
    props: MarkdownErrorBoundaryProps,
    state: MarkdownErrorBoundaryState,
  ): MarkdownErrorBoundaryState | null {
    if (props.source !== state.lastSource) {
      return { hasError: false, lastSource: props.source };
    }
    return null;
  }

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <pre className="whitespace-pre-wrap break-words font-sans text-inherit">
          {this.props.source}
        </pre>
      );
    }
    return this.props.children;
  }
}
