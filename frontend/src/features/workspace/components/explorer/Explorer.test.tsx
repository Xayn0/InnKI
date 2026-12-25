import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/shared/ui';
import { focusedDocumentId } from '../../model/editorLayout';
import { useEditorStore } from '../../state/editorStore';
import { useLibraryStore } from '../../state/libraryStore';
import { usePlaceStore } from '../../state/placeStore';
import { useUiStore } from '../../state/uiStore';
import { draft, folder } from '../../testing/fixtures';
import { Explorer } from './Explorer';

const row = (name: string) => screen.getByRole('treeitem', { name });

beforeEach(() => {
  // jsdom has no media queries.
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  useLibraryStore.setState({
    status: 'ready',
    folders: [folder('Math'), folder('Algebra', 'Math'), folder('Physics')],
    documents: [draft('Matrices', 'Algebra'), draft('Sets', 'Math'), draft('Waves', 'Physics')],
  });
  usePlaceStore.setState({ notebookId: 'Math' });
  render(
    <TooltipProvider>
      <Explorer />
    </TooltipProvider>,
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  useUiStore.setState({ dialog: null, renaming: null });
});

describe('Explorer keyboard navigation', () => {
  it('shows nothing of the other notebooks', () => {
    expect(row('Sets')).toBeInTheDocument();
    expect(screen.queryByRole('treeitem', { name: 'Physics' })).toBeNull();
    expect(screen.queryByRole('treeitem', { name: 'Math' })).toBeNull();
  });

  it('expands a folder, opens a document inside and collapses the folder again', async () => {
    const user = userEvent.setup();
    act(() => row('Algebra').focus());
    expect(row('Algebra')).toHaveAttribute('aria-expanded', 'false');

    await user.keyboard('{ArrowRight}{ArrowRight}{Enter}');
    expect(row('Matrices')).toHaveFocus();
    expect(row('Matrices')).toHaveAttribute('aria-level', '2');
    expect(row('Matrices')).toHaveAttribute('aria-selected', 'true');
    expect(focusedDocumentId(useEditorStore.getState().layout)).toBe('Matrices');

    await user.keyboard('{ArrowLeft}{ArrowLeft}');
    expect(row('Algebra')).toHaveFocus();
    expect(screen.queryByRole('treeitem', { name: 'Matrices' })).not.toBeInTheDocument();
  });

  it('finds rows by typing their name', async () => {
    act(() => row('Algebra').focus());
    await userEvent.keyboard('se');
    expect(row('Sets')).toHaveFocus();
  });

  it('renames in place, and Escape keeps the old name', async () => {
    const rename = vi.spyOn(useLibraryStore.getState(), 'rename').mockResolvedValue();
    act(() => row('Sets').focus());
    await userEvent.keyboard('{F2}');
    expect(await screen.findByRole('textbox', { name: 'Name' })).toHaveFocus();
    await userEvent.keyboard('Groups{Escape}');
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(rename).not.toHaveBeenCalled();
  });

  it('asks before deleting', async () => {
    act(() => row('Sets').focus());
    await userEvent.keyboard('{Delete}');
    expect(useUiStore.getState().dialog).toMatchObject({ type: 'delete', items: [{ id: 'Sets' }] });
  });
});
