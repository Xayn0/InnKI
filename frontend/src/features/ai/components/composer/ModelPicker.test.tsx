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

  it('shows free models that are not set up yet, and lets the user choose them', async () => {
    render(<ModelPicker onConnect={vi.fn()} />);
    await openMenu();
    expect(item(/Gemma/)).toHaveTextContent('Cloudflare, not set up yet');
    await userEvent.click(item(/Gemma/));
    expect(useSettingsStore.getState().model).toBe('free-gemma');
  });

  it('notices on opening that the server has got a key', async () => {
    fetchModels.mockResolvedValue({ models: [CLAUDE, FREE, { ...GEMMA, available: true }] });
    render(<ModelPicker onConnect={vi.fn()} />);
    await openMenu();
    await waitFor(() =>
      expect(item(/Gemma/)).toHaveTextContent('Cloudflare, about 50 answers a day'),
    );
  });

  it('keeps the list when the server cannot be asked again', async () => {
    fetchModels.mockRejectedValue(new Error('offline'));
    render(<ModelPicker onConnect={vi.fn()} />);
    await openMenu();
    expect(item(/Gemma/)).toBeInTheDocument();
  });

  it('leads from a model that needs an account to connecting one', async () => {
    const onConnect = vi.fn();
    render(<ModelPicker onConnect={onConnect} />);
    await openMenu();
    expect(item(/Claude Opus/)).toHaveTextContent('Needs your own AI account');
    await userEvent.click(item(/Claude Opus/));
    expect(onConnect).toHaveBeenCalledTimes(1);
    expect(useSettingsStore.getState().model).toBe(AUTO_MODEL);
  });

  it('offers that model once an account is connected', async () => {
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
});
