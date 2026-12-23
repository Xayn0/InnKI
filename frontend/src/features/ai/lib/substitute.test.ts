import { describe, expect, it } from 'vitest';
import { finishAnswer, newExchange, type AssistantMessage } from '../state/thread';
import { firstSubstituteId, isFromSubstitute } from './substitute';

function answer(requested: string, used: string): AssistantMessage {
  const [, message] = newExchange('q', { mode: 'agent', model: requested });
  return finishAnswer({ ...message, model: { id: used, label: used } }, { status: 'done' });
}

describe('isFromSubstitute', () => {
  it('is true only when the user could expect Claude', () => {
    expect(isFromSubstitute(answer('auto', 'gemma'))).toBe(true);
    expect(isFromSubstitute(answer('auto', 'claude-haiku-5-5'))).toBe(false);
    expect(isFromSubstitute(answer('free', 'gemma'))).toBe(false);
  });

  it('waits for the end of the run', () => {
    const [, running] = newExchange('q', { mode: 'agent', model: 'auto' });
    expect(isFromSubstitute({ ...running, model: { id: 'gemma', label: 'Gemma' } })).toBe(false);
  });
});

it('finds the first such answer of a thread', () => {
  const thread = [answer('auto', 'claude-haiku-5-5'), answer('auto', 'gemma'), answer('auto', 'x')];
  expect(firstSubstituteId(thread)).toBe(thread[1]?.id);
});
