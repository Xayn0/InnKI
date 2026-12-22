import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { PaneErrorBoundary } from './PaneErrorBoundary';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('contains a crash to its pane and can try again', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  let isBroken = true;
  const Document = () => {
    if (isBroken) throw new Error('Broken scene');
    return <p>First document</p>;
  };

  render(
    <>
      <PaneErrorBoundary>
        <Document />
      </PaneErrorBoundary>
      <PaneErrorBoundary>
        <p>Second document</p>
      </PaneErrorBoundary>
    </>,
  );
  expect(screen.getByText('This document cannot be shown')).toBeInTheDocument();
  expect(screen.getByText('Second document')).toBeInTheDocument();

  isBroken = false;
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(screen.getByText('First document')).toBeInTheDocument();
});
