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
  service: 'OpenRouter',
  priceIn: 4,
  priceOut: 20,
};
const QWEN: ModelInfo = {
  id: 'or-qwen-4-35b',
  label: 'Qwen 4 35B',
  tier: 'fast',
  available: true,
  isFree: false,
  service: 'OpenRouter',
  priceIn: 0.02,
  priceOut: 0.15,
};

const fetchModels = vi.hoisted(() => vi.fn<() => Promise<ModelsResponse>>());
vi.mock('../../api/accountApi', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchModels,
}));

const openMenu = () => userEvent.click(screen.getByRole('button', { name: /^Model/ }));
const radioItem = (name: RegExp) => screen.getByRole('menuitemradio', { name });
const menuItem = (name: RegExp) => screen.getByRole('menuitem', { name });

beforeEach(() => {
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
  it('shows Auto as free models only and allows selecting it', async () => {
    useSettingsStore.setState({ model: 'free' });
    render(<ModelPicker onConnect={vi.fn()} />);
    await openMenu();
    const auto = radioItem(/Auto/);
    expect(auto).toHaveTextContent('Free models only');
    await userEvent.click(auto);
    expect(useSettingsStore.getState().model).toBe(AUTO_MODEL);
  });

  it('hides providers with no available or unlocked models', async () => {
    render(<ModelPicker onConnect={vi.fn()} />);
    await openMenu();
    expect(screen.queryByRole('menuitem', { name: /Cloudflare/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /OpenRouter/ })).not.toBeInTheDocument();
    expect(screen.getByText('Connect your account')).toBeInTheDocument();
    expect(radioItem(/^Free model/)).toBeInTheDocument();
  });

  it('navigates from provider list into models with prices and back', async () => {
    fetchModels.mockResolvedValue({
      models: [CLAUDE, QWEN, FREE, { ...GEMMA, available: true }],
    });
    useConnectionStore.setState({ stored: ['openrouter'] });
    render(<ModelPicker onConnect={vi.fn()} />);
    await openMenu();
    await waitFor(() => {
      expect(menuItem(/OpenRouter/)).toHaveTextContent('2 · $0.02–$4/M');
      expect(menuItem(/Cloudflare/)).toHaveTextContent('1 · Free');
    });

    await userEvent.click(menuItem(/OpenRouter/));
    expect(radioItem(/Claude Opus/)).toHaveTextContent('$4 / $20');
    expect(radioItem(/Qwen 4 35B/)).toHaveTextContent('$0.02 / $0.15');

    await userEvent.click(menuItem(/Providers/));
    await userEvent.click(menuItem(/Cloudflare/));
    expect(radioItem(/Gemma/)).toHaveTextContent('Free');
    expect(radioItem(/Gemma/)).toHaveTextContent('about 50 answers a day');

    await userEvent.click(radioItem(/Gemma/));
    expect(useSettingsStore.getState().model).toBe('free-gemma');
    expect(screen.getByRole('button', { name: 'Model: Gemma · Cloudflare' })).toBeInTheDocument();
  });

  it('resets back to the providers list when the menu closes', async () => {
    const models = [CLAUDE, FREE, { ...GEMMA, available: true }];
    useModelStore.setState({ models });
    fetchModels.mockResolvedValue({ models });
    render(<ModelPicker onConnect={vi.fn()} />);
    await openMenu();
    await userEvent.click(menuItem(/Cloudflare/));
    expect(radioItem(/Gemma/)).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await openMenu();
    expect(menuItem(/Cloudflare/)).toBeInTheDocument();
  });

  it('keeps the selected model visible even if it becomes unavailable', async () => {
    useSettingsStore.setState({ model: 'free-gemma' });
    render(<ModelPicker onConnect={vi.fn()} />);
    await openMenu();
    await userEvent.click(menuItem(/Cloudflare/));
    expect(radioItem(/Gemma/)).toHaveTextContent('not set up yet');
  });

  it('keeps the list when the server cannot be asked again', async () => {
    useModelStore.setState({ models: [CLAUDE, FREE, { ...GEMMA, available: true }] });
    fetchModels.mockRejectedValue(new Error('offline'));
    render(<ModelPicker onConnect={vi.fn()} />);
    await openMenu();
    await userEvent.click(menuItem(/Cloudflare/));
    expect(radioItem(/Gemma/)).toBeInTheDocument();
  });

  it('groups locked Claude models under Anthropic when only Anthropic is connected', async () => {
    useConnectionStore.setState({ stored: ['anthropic'] });
    render(<ModelPicker onConnect={vi.fn()} />);
    await openMenu();
    expect(screen.queryByText('Connect your account')).not.toBeInTheDocument();
    await userEvent.click(menuItem(/Anthropic/));
    await userEvent.click(radioItem(/Claude Opus/));
    expect(useSettingsStore.getState().model).toBe('claude-opus');
  });

  it('shows a model from the user’s own account by its name', async () => {
    useSettingsStore.setState({ model: ownModelId('openrouter', 'nvidia/nemotron-nano') });
    render(<ModelPicker onConnect={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Model: nemotron-nano' })).toBeInTheDocument();
    await openMenu();
    expect(radioItem(/nemotron-nano/)).toBeChecked();
  });

  it('allows the trigger label to shrink and truncate without overflowing the footer', () => {
    render(<ModelPicker onConnect={vi.fn()} />);
    const button = screen.getByRole('button', { name: /^Model/ });
    expect(button).toHaveClass('min-w-0', 'shrink', 'overflow-hidden');
    expect(button.querySelector('span')).toHaveClass('min-w-0', 'max-w-full');
  });

  it('supports controlled value and onValueChange without changing settings store', async () => {
    const models = [CLAUDE, FREE, { ...GEMMA, available: true }];
    useModelStore.setState({ models });
    fetchModels.mockResolvedValue({ models });
    const onValueChange = vi.fn();
    useSettingsStore.setState({ model: AUTO_MODEL });

    render(<ModelPicker value="auto" onValueChange={onValueChange} />);
    await openMenu();
    await userEvent.click(menuItem(/Cloudflare/));
    await userEvent.click(radioItem(/Gemma/));

    expect(onValueChange).toHaveBeenCalledWith('free-gemma');
    expect(useSettingsStore.getState().model).toBe(AUTO_MODEL);
  });
});
