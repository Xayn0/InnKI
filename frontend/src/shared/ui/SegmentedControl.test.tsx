import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { SegmentedControl } from './SegmentedControl';

const THEMES = [
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'system', label: 'System' },
] as const;

type Theme = (typeof THEMES)[number]['value'];

function ThemePicker() {
  const [theme, setTheme] = useState<Theme>('light');
  return <SegmentedControl label="Theme" options={THEMES} value={theme} onValueChange={setTheme} />;
}

const radio = (name: string) => screen.getByRole('radio', { name });

describe('SegmentedControl', () => {
  afterEach(cleanup);

  it('selects the clicked option', async () => {
    render(<ThemePicker />);
    await userEvent.click(radio('Dark'));
    expect(radio('Dark')).toBeChecked();
    expect(radio('Light')).not.toBeChecked();
  });

  it('is a single tab stop on the selected option', async () => {
    render(<ThemePicker />);
    await userEvent.tab();
    expect(radio('Light')).toHaveFocus();
    await userEvent.tab();
    expect(document.body).toHaveFocus();
  });

  it('moves selection and focus with the arrow keys, wrapping at both ends', async () => {
    render(<ThemePicker />);
    await userEvent.tab();
    await userEvent.keyboard('{ArrowLeft}');
    expect(radio('System')).toBeChecked();
    expect(radio('System')).toHaveFocus();
    await userEvent.keyboard('{ArrowRight}');
    expect(radio('Light')).toBeChecked();
  });

  it('jumps to the first and last option with Home and End', async () => {
    render(<ThemePicker />);
    await userEvent.tab();
    await userEvent.keyboard('{End}');
    expect(radio('System')).toHaveFocus();
    await userEvent.keyboard('{Home}');
    expect(radio('Light')).toHaveFocus();
  });
});
