import type { ReactNode } from 'react';
import { useStore } from 'zustand';
import { useCanvas } from '../hooks/canvasContext';
import { PreviewActionsAnchor } from './PreviewActionsAnchor';

interface PreviewActionsProps {
  render: (proposalId: string) => ReactNode;
}

/** The accept/reject controls of every pending AI proposal, each next to its content. */
export function PreviewActions({ render }: PreviewActionsProps) {
  const { store } = useCanvas();
  const preview = useStore(store, (state) => state.preview);
  return preview.map((item) => (
    <PreviewActionsAnchor key={item.proposalId} item={item}>
      {render(item.proposalId)}
    </PreviewActionsAnchor>
  ));
}
