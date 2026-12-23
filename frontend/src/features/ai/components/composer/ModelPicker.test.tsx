import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ModelInfo } from '../../protocol';
import { useConnectionStore } from '../../state/connectionStore';
import { useModelStore } from '../../state/modelStore';
import { AUTO_MODEL, useSettingsStore } from '../../state/settingsStore';
import { ModelPicker } from './ModelPicker';

const FREE: ModelInfo = {
  id: 'free',
  label: 'Free model',
  provider: 'openrouter',
  tier: 'fast',
  vision: true,
  available: true,
};
const CLAUDE: ModelInfo = { ...FREE, id: 'claude-opus', label: 'Claude Opus', available: false };

const openMenu = () => userEvent.click(screen.getByRole('button', { name: /^Model/ }));
const item = (name: RegExp) => screen.getByRole('menuitemradio', { name });

beforeEach(() => useModelStore.setState({ models: [FREE, CLAUDE] }));

afterEach(() => {
  useModelStore.setState({ models: [] });
  useConnectionStore.setState({ stored: [], tabKey: null });
  useSettingsStore.setState({ model: AUTO_MODEL });
});

describe('ModelPicker', () => {
  it('chooses an available model', async () => {
    render(<ModelPicker onConnect={vi.fn()} />);
    await openMenu();
    await userEvent.click(item(/Free model/));
    expect(useSettingsStore.getState().model).toBe('free');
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
});
