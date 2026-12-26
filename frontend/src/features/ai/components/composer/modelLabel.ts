import type { ModelInfo } from '../../protocol';

const OWN_MODEL = /^own:[^:]+:(.+)$/;

export function modelLabel(id: string, models: readonly ModelInfo[]): string {
  const found = models.find((model) => model.id === id);
  if (found) return found.service ? `${found.label} · ${found.service}` : found.label;
  return ownModelName(id) ?? 'Auto';
}

export function ownModelName(id: string): string | null {
  const name = OWN_MODEL.exec(id)?.[1];
  return name?.split('/').at(-1) ?? null;
}

export function formatUsd(amount: number): string {
  const formatted = amount >= 10 || Number.isInteger(amount) ? String(amount) : amount.toFixed(2);
  return `$${formatted.replace(/\.00$/, '')}`;
}
