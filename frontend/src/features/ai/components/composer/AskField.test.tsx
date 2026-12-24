import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/shared/ui';
import { setNoteLibrary, type NoteLibrary, type OtherNote } from '../../run/noteLibrary';
import { useAssistantStore } from '../../state/assistantStore';
import { AskField } from './AskField';

const NOTES = [1, 2, 3, 4].map((number): OtherNote => ({
  id: `lecture-${number}`,
  title: `Lecture ${number}`,
  kind: 'draft',
  folder: '',
}));
/** Takes the first one that is offered. */
const choose = vi.fn<NoteLibrary['choose']>();

function Question() {
  const [text, setText] = useState('');
  return (
    <TooltipProvider>
      <AskField
        documentId="sheet"
        value={text}
        onChange={setText}
        onSend={() => {}}
        onStop={() => {}}
        isRunning={false}
        placeholder=""
      />
    </TooltipProvider>
  );
}

const field = () => screen.getByRole('textbox');
const addButton = () => screen.getByRole('button', { name: 'Use another note' });

beforeEach(() => {
  choose.mockReset().mockImplementation(async (notes) => notes[0] ?? null);
  setNoteLibrary({ list: () => NOTES, choose });
  render(<Question />);
});

afterEach(() => useAssistantStore.setState({ sessions: {} }));

describe('AskField', () => {
  it('puts the name of a note in the place of an @', async () => {
    await userEvent.type(field(), 'Solve it as in @');
    expect(await screen.findByText('Lecture 1')).toBeInTheDocument();
    expect(field()).toHaveValue('Solve it as in Lecture 1');
    expect(field()).toHaveFocus();
  });

  it('keeps an @ when the user wants no note', async () => {
    choose.mockResolvedValue(null);
    await userEvent.type(field(), '@ 5 pm');
    expect(field()).toHaveValue('@ 5 pm');
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
  });

  it('takes up to three notes, and gives each back', async () => {
    for (let count = 0; count < 3; count += 1) await userEvent.click(addButton());
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'Lecture 1',
      'Lecture 2',
      'Lecture 3',
    ]);
    expect(addButton()).toBeDisabled();
    await userEvent.type(field(), '@');
    expect(choose).toHaveBeenCalledTimes(3);

    await userEvent.click(screen.getByRole('button', { name: 'Remove Lecture 2' }));
    expect(screen.queryByText('Lecture 2')).not.toBeInTheDocument();
    expect(addButton()).toBeEnabled();
  });
});
