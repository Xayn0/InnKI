import { useEffect, useState } from 'react';
import { AccountError, fetchUsage, type AccountUsage } from '../api/accountApi';

export type UsageState =
  | { status: 'loading' }
  | { status: 'ready'; usage: AccountUsage }
  | { status: 'failed'; message: string };

/** The plan and what is used of it, asked anew whenever the settings are opened. */
export function useUsage() {
  const [state, setState] = useState<UsageState>({ status: 'loading' });
  useEffect(() => void loadUsage().then(setState), []);

  const reload = () => {
    setState({ status: 'loading' });
    void loadUsage().then(setState);
  };
  return { state, reload };
}

async function loadUsage(): Promise<UsageState> {
  try {
    return { status: 'ready', usage: await fetchUsage() };
  } catch (error) {
    const message = error instanceof AccountError ? error.message : 'Something went wrong.';
    return { status: 'failed', message };
  }
}
