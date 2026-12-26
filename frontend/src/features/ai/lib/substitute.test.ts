import { describe, expect, it } from 'vitest';
import { finishAnswer, newExchange, type AssistantMessage } from '../state/thread';
import { firstSubstituteId, isFromSubstitute } from './substitute';

function answer(requested: string, used: string): AssistantMessage {
  const [, message] = newExchange('q', { mode: 'agent', model: requested });
  return finishAnswer({ ...message, model: { id: used, label: used } }, { status: 'done' });
}

describe('isFromSubstitute', () => {
  it('is true only when a requested Claude model fell back to another model', () => {
    expect(isFromSubstitute(answer('auto', 'gemma'))).toBe(false);
    expect(isFromSubstitute(answer('claude-opus-5-6', 'gemma'))).toBe(true);
    expect(isFromSubstitute(answer('claude-opus-5-6', 'claude-haiku-5-5'))).toBe(false);
    expect(isFromSubstitute(answer('free', 'gemma'))).toBe(false);
  });

  it('waits for the end of the run', () => {
    const [, running] = newExchange('q', { mode: 'agent', model: 'claude-opus-5-6' });
    expect(isFromSubstitute({ ...running, model: { id: 'gemma', label: 'Gemma' } })).toBe(false);
  });
});

it('finds the first such answer of a thread', () => {
  const thread = [
    answer('auto', 'gemma'),
    answer('claude-opus-5-6', 'claude-haiku-5-5'),
    answer('claude-opus-5-6', 'gemma'),
    answer('claude-opus-5-6', 'x'),
  ];
  expect(firstSubstituteId(thread)).toBe(thread[2]?.id);
});
