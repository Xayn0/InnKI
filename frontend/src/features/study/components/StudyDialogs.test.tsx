/** Booking and looking back, as the user does it. */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Repositories, StudySession } from '@/services/persistence';
import { TooltipProvider } from '@/shared/ui';
import { DEEP, PLAYFUL } from '../model/quotes';
import { useNotebookStore } from '../state/notebookStore';
import { openStudyDialog, useStudyDialogStore } from '../state/studyDialogStore';
import { useStudyStore } from '../state/studyStore';
import { booked, HOUR } from '../testing/fixtures';
import { StudyDialogs } from './StudyDialogs';

const user = userEvent.setup();
const sessions = () => useStudyStore.getState().sessions;
const createNotebook = vi.fn(async (name: string) => ({ id: 'created', name }));

function show(...list: StudySession[]): void {
  const study = { addSession: async () => {}, updateSession: async () => {} };
  const source = { study } as unknown as Repositories;
  useStudyStore.setState({ status: 'ready', sessions: list, source });
  render(
    <TooltipProvider>
      <StudyDialogs />
    </TooltipProvider>,
  );
}

beforeEach(() => {
  createNotebook.mockClear();
  useNotebookStore.setState({
    notebooks: [{ id: 'math', name: 'Maths' }],
    create: createNotebook,
  });
  useStudyDialogStore.setState({ dialog: null });
});

describe('booking a session', () => {
  it('creates a notebook for a new subject, and keeps the goals that were filled in', async () => {
    show();
    openStudyDialog({ type: 'book' });
    await user.type(await screen.findByLabelText('What do you want to study?'), 'Physics');
    await user.type(screen.getByLabelText('Goal 1'), 'Sheet 3{Enter}');
    await waitFor(() => expect(screen.getByLabelText('Goal 2')).toHaveFocus());
    await user.click(screen.getByRole('radio', { name: /Deep work/ }));
    await user.click(screen.getByRole('button', { name: 'Book it' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(createNotebook).toHaveBeenCalledWith('Physics');
    expect(sessions()).toMatchObject([
      {
        title: 'Physics',
        notebookId: 'created',
        plan: 'deep-work',
        plannedMinutes: 60,
        goals: [{ text: 'Sheet 3', isReached: null, note: '' }],
      },
    ]);
  });

  it('uses the notebook it was opened for, and its name without a subject', async () => {
    show();
    openStudyDialog({ type: 'book', notebookId: 'math' });
    expect(await screen.findByLabelText('Notebook')).toHaveValue('math');
    await user.click(screen.getByRole('button', { name: 'Book it' }));
    await waitFor(() => expect(sessions()).toHaveLength(1));
    expect(sessions()[0]).toMatchObject({ title: 'Maths', notebookId: 'math' });
    expect(createNotebook).not.toHaveBeenCalled();
  });

  it('says what is missing, next to the field', async () => {
    show();
    openStudyDialog({ type: 'book' });
    await user.click(await screen.findByRole('button', { name: 'Book it' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Say what you want to study.');
    expect(screen.getByLabelText('What do you want to study?')).toHaveAttribute('aria-invalid');

    await user.type(screen.getByLabelText('What do you want to study?'), 'Physics');
    fireEvent.change(screen.getByLabelText('Day'), { target: { value: '2020-01-01' } });
    await user.click(screen.getByRole('button', { name: 'Book it' }));
    expect(screen.getByRole('alert')).toHaveTextContent('in the past');
    expect(sessions()).toEqual([]);
  });

  it('changes a session instead of adding one', async () => {
    const session = booked(Date.now() + 5 * HOUR);
    show(session);
    openStudyDialog({ type: 'session', sessionId: session.id });
    await user.click(await screen.findByRole('button', { name: 'Change' }));
    await user.selectOptions(await screen.findByLabelText('How long'), '2 h');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sessions()[0]?.plannedMinutes).toBe(120));
    expect(sessions()).toHaveLength(1);
  });
});

describe('looking back', () => {
  const goals = ['Sheet 3', 'Sheet 4'].map((text) => ({ text, isReached: null, note: '' }));
  const linesFor = (outcome: 'good' | 'bad') =>
    [...PLAYFUL[outcome], ...DEEP[outcome]].map(({ text }) => text);
  const line = () => screen.getByRole('figure').querySelector('blockquote')?.textContent ?? '';

  it('asks about one goal after the other and has a comment', async () => {
    const session = booked(Date.now() - 3 * HOUR, 60, { goals });
    show(session);
    openStudyDialog({ type: 'review', sessionId: session.id });
    expect(await screen.findByText('Goal 1 of 2')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    await user.click(screen.getByRole('radio', { name: 'Did it' }));
    await user.type(screen.getByLabelText('Your note'), 'Easy');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(screen.getByRole('radio', { name: 'Not this time' }));
    await user.click(screen.getByRole('button', { name: 'Finish' }));

    expect(screen.getByRole('heading', { name: '1 of 2 goals reached' })).toBeInTheDocument();
    expect(linesFor('good')).toContain(line().replace(/^“|”$/g, ''));
    expect(sessions()[0]?.reviewedAt).not.toBeNull();
    expect(sessions()[0]?.goals).toEqual([
      { text: 'Sheet 3', isReached: true, note: 'Easy' },
      { text: 'Sheet 4', isReached: false, note: '' },
    ]);
  });

  it('is less kind when nothing was reached', async () => {
    const session = booked(Date.now() - 3 * HOUR, 60, { goals: goals.slice(1) });
    show(session);
    openStudyDialog({ type: 'review', sessionId: session.id });
    await user.click(await screen.findByRole('radio', { name: 'Not this time' }));
    await user.click(screen.getByRole('button', { name: 'Finish' }));
    expect(linesFor('bad')).toContain(line().replace(/^“|”$/g, ''));
  });
});
