import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ownModelId, type ModelInfo, type ModelsResponse } from '../../protocol';
import { useConnectionStore } from '../../state/connectionStore';
import { useModelStore } from '../../state/modelStore';
import { AUTO_MODEL, useSettingsStore } from '../../state/settingsStore';
import { ModelPicker } from './ModelPicker';

const FREE: ModelInfo = {
  id: 'free',
  label: 'Free model',
  tier: 'fast',
  available: true,
  isFree: true,
};
const GEMMA: ModelInfo = {
  ...FREE,
  id: 'free-gemma',
  label: 'Gemma',
  available: false,
  service: 'Cloudflare',
  allowance: 'about 50 answers a day',
};
const CLAUDE: ModelInfo = {
  id: 'claude-opus',
  label: 'Claude Opus',
  tier: 'balanced',
  available: false,
  isFree: false,
};

const fetchModels = vi.hoisted(() => vi.fn<() => Promise<ModelsResponse>>());
vi.mock('../../api/accountApi', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchModels,
}));

const openMenu = () => userEvent.click(screen.getByRole('button', { name: /^Model/ }));
const item = (name: RegExp) => screen.getByRole('menuitemradio', { name });

beforeEach(() => {
  // jsdom has no layout, so there is nothing to scroll.
  Element.prototype.scrollIntoView = vi.fn();
  const models = [CLAUDE, FREE, GEMMA];
  useModelStore.setState({ models });
  fetchModels.mockResolvedValue({ models });
});

afterEach(() => {
  useModelStore.setState({ models: [] });
  useConnectionStore.setState({ stored: [], tabKeys: {} });
  useSettingsStore.setState({ model: AUTO_MODEL });
});

describe('ModelPicker', () => {
  it('chooses an available model', async () => {
    render(<ModelPicker onConnect={vi.fn()} />);
    await openMenu();
    await userEvent.click(item(/Free model/));
    expect(useSettingsStore.getState().model).toBe('free');
  });

  it('hides free models that are not set up yet and locked paid models', async () => {
    render(<ModelPicker onConnect={vi.fn()} />);
    await openMenu();
    expect(screen.queryByRole('menuitemradio', { name: /Gemma/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitemradio', { name: /Claude Opus/ })).not.toBeInTheDocument();
    expect(screen.getByText('Connect your account')).toBeInTheDocument();
  });

  it('shows a model with its provider and allowance once the server has a key', async () => {
    fetchModels.mockResolvedValue({ models: [CLAUDE, FREE, { ...GEMMA, available: true }] });
    render(<ModelPicker onConnect={vi.fn()} />);
    await openMenu();
    await waitFor(() => {
      const option = item(/Gemma/);
      expect(option).toHaveTextContent('Cloudflare');
      expect(option).toHaveTextContent('about 50 answers a day');
    });
    await userEvent.click(item(/Gemma/));
    expect(useSettingsStore.getState().model).toBe('free-gemma');
    expect(screen.getByRole('button', { name: 'Model: Gemma · Cloudflare' })).toBeInTheDocument();
  });

  it('keeps the selected model visible even if it becomes unavailable', async () => {
    useSettingsStore.setState({ model: 'free-gemma' });
    render(<ModelPicker onConnect={vi.fn()} />);
    await openMenu();
    expect(item(/Gemma/)).toHaveTextContent('not set up yet');
  });

  it('keeps the list when the server cannot be asked again', async () => {
    useModelStore.setState({ models: [CLAUDE, FREE, { ...GEMMA, available: true }] });
    fetchModels.mockRejectedValue(new Error('offline'));
    render(<ModelPicker onConnect={vi.fn()} />);
    await openMenu();
    expect(item(/Gemma/)).toBeInTheDocument();
  });

  it('offers Claude once an account is connected', async () => {
    useConnectionStore.setState({ stored: ['openrouter'] });
    render(<ModelPicker onConnect={vi.fn()} />);
    await openMenu();
    expect(screen.queryByText('Connect your account')).not.toBeInTheDocument();
    await userEvent.click(item(/Claude Opus/));
    expect(useSettingsStore.getState().model).toBe('claude-opus');
  });

  it('shows a model from the user’s own account by its name', async () => {
    useSettingsStore.setState({ model: ownModelId('openrouter', 'nvidia/nemotron-nano') });
    render(<ModelPicker onConnect={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Model: nemotron-nano' })).toBeInTheDocument();
    await openMenu();
    expect(item(/nemotron-nano/)).toBeChecked();
  });

  it('allows the trigger label to shrink and truncate without overflowing the footer', () => {
    render(<ModelPicker onConnect={vi.fn()} />);
    const button = screen.getByRole('button', { name: /^Model/ });
    expect(button).toHaveClass('min-w-0', 'shrink', 'overflow-hidden');
    expect(button.querySelector('span')).toHaveClass('min-w-0', 'max-w-full');
  });
});
