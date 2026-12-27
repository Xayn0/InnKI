import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TooltipProvider } from '@/shared/ui';
import { useAssistantStore } from '../../state/assistantStore';
import { useSettingsStore } from '../../state/settingsStore';
import { openScene, rect, sceneOf, stroke } from '../../testing/fixtures';
import { Composer } from './Composer';

const DOC = 'doc';
const HINT =
  'Sees what is framed on screen. Keep your work visible, lasso-select it, or switch to Whole canvas.';

let canvas: ReturnType<typeof openScene>;

function renderComposer(isPdf = false) {
  return render(
    <TooltipProvider>
      <Composer documentId={DOC} documentTitle="Notes" isPdf={isPdf} />
    </TooltipProvider>,
  );
}

beforeEach(() => {
  useSettingsStore.setState({ scope: 'visible', mode: 'agent' });
  canvas = openScene(DOC, sceneOf(stroke('s1', rect(100, 100, 120, 30))));
});

afterEach(() => {
  canvas.close();
  useAssistantStore.setState({ sessions: {} });
  useSettingsStore.setState({ scope: 'visible', mode: 'agent' });
});

describe('Composer', () => {
  it('shows the framing hint for visible canvas content with no selection', () => {
    renderComposer();
    expect(screen.getByText(HINT)).toBeInTheDocument();
  });

  it('hides the framing hint when scope is document', () => {
    useSettingsStore.setState({ scope: 'document' });
    renderComposer();
    expect(screen.queryByText(HINT)).not.toBeInTheDocument();
  });

  it('hides the framing hint when a selection is active', () => {
    renderComposer();
    expect(screen.getByText(HINT)).toBeInTheDocument();
    act(() => canvas.store.setState({ selection: ['s1'] }));
    expect(screen.queryByText(HINT)).not.toBeInTheDocument();
  });

  it('hides the framing hint on PDFs', () => {
    renderComposer(true);
    expect(screen.queryByText(HINT)).not.toBeInTheDocument();
  });

  it('hides the framing hint on an empty canvas', () => {
    canvas.close();
    canvas = openScene(DOC, sceneOf());
    renderComposer();
    expect(screen.queryByText(HINT)).not.toBeInTheDocument();
  });
});
