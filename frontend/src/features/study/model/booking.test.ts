import { describe, expect, it } from 'vitest';
import { booked, daysAgo, HOUR, NOON } from '../testing/fixtures';
import { checkForm, createForm, NEW_NOTEBOOK } from './booking';

const at = (hour: number, minute: number) => new Date(2026, 11, 23, hour, minute);

describe('createForm', () => {
  it('suggests a new notebook and the next half hour', () => {
    const form = createForm({}, NOON);
    expect(form).toMatchObject({ notebookId: NEW_NOTEBOOK, day: '2026-12-23', time: '12:30' });
    expect(createForm({}, at(12, 27)).time).toBe('13:00');
    expect(createForm({}, at(23, 50))).toMatchObject({ day: '2026-12-24', time: '00:00' });
  });

  it('suggests the morning on a later day', () => {
    const form = createForm({ day: daysAgo(-2, 0) }, NOON);
    expect(form).toMatchObject({ day: '2026-12-25', time: '10:00' });
  });

  it('takes over a session, but not the time of one that is booked again', () => {
    const goals = [{ text: 'Sheet 3', isReached: false, note: 'Too hard' }];
    const session = booked(daysAgo(1, 9), 0, { goals, plannedMinutes: 90 });
    const form = createForm({ session, isCopy: true }, NOON);
    expect(form).toMatchObject({ notebookId: 'math', minutes: 90, goals: ['Sheet 3'] });
    expect(form.day).toBe('2026-12-23');
    expect(createForm({ session }, NOON)).toMatchObject({ day: '2026-12-22', time: '09:00' });
  });
});

describe('checkForm', () => {
  const form = { ...createForm({}, NOON), title: 'Sets' };
  const check = (change: Partial<typeof form>, sessions = [] as ReturnType<typeof booked>[]) =>
    checkForm({ ...form, ...change }, sessions, NOON);

  it('accepts a complete one', () => {
    expect(check({})).toEqual({ isValid: true, startsAt: at(12, 30) });
    // A few minutes late is fine.
    expect(check({ time: '11:55' }).isValid).toBe(true);
  });

  it('needs a subject only for a new notebook', () => {
    expect(check({ title: ' ' })).toMatchObject({ isValid: false, field: 'title' });
    expect(check({ title: '', notebookId: 'math' }).isValid).toBe(true);
  });

  it.each([
    ['no time', { time: '' }],
    ['the past', { time: '09:00' }],
    ['a year that was mistyped', { day: '2062-12-23' }],
  ])('refuses %s', (_, change) => {
    expect(check(change)).toMatchObject({ isValid: false, field: 'time' });
  });

  it('refuses two sessions at once', () => {
    const lecture = booked(NOON.getTime() + HOUR, 0, { title: 'Physics' });
    expect(check({}, [lecture])).toMatchObject({
      isValid: false,
      message: expect.stringContaining('Physics'),
    });
  });
});
