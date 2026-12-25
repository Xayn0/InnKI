import { describe, expect, it } from 'vitest';
import { advance, nextPhase, parseTimer, setRunning, shownSeconds, startTimer } from './timer';

const MINUTE = 60 * 1000;
const pomodoro = () => startTimer('session', 'pomodoro', 0);

/** As the app does it: in small steps. Returns the timer and what was studied. */
function run(timer: ReturnType<typeof startTimer>, minutes: number, stepMs = 1000) {
  let studied = 0;
  const begun: string[] = [];
  const start = timer.countedUntil;
  for (let now = start + stepMs; now <= start + minutes * MINUTE; now += stepMs) {
    const step = advance(timer, now);
    timer = step.timer;
    studied += step.studiedSeconds;
    if (step.begun) begun.push(step.begun);
  }
  return { timer, studied, begun };
}

describe('timer', () => {
  it('counts down work, then the break, and then begins the next round', () => {
    const { timer, studied, begun } = run(pomodoro(), 31);
    expect(begun).toEqual(['break', 'focus']);
    expect(timer).toMatchObject({ phase: 'focus', round: 2, elapsed: 60 });
    expect(shownSeconds(timer)).toBe(24 * 60);
    // The break is not studying.
    expect(studied).toBe(26 * 60);
  });

  it('gives a longer break after every fourth round', () => {
    const { timer } = run(pomodoro(), 4 * 30);
    expect(timer).toMatchObject({ phase: 'break', round: 4 });
    expect(shownSeconds(timer)).toBe(10 * 60);
  });

  it('is exact when a page in the background ticks only once a minute', () => {
    const { timer, studied } = run(pomodoro(), 27, 45 * 1000);
    expect(studied).toBe(25 * 60);
    expect(timer).toMatchObject({ phase: 'break', elapsed: 2 * 60 });
  });

  it('counts up without an end in freestyle', () => {
    const { timer, studied, begun } = run(startTimer('session', 'freestyle', 0), 200);
    expect(begun).toEqual([]);
    expect(studied).toBe(200 * 60);
    expect(shownSeconds(timer)).toBe(200 * 60);
  });

  it('counts nothing while it is paused', () => {
    const paused = setRunning(run(pomodoro(), 10).timer, false, 10 * MINUTE);
    const step = advance(paused, 20 * MINUTE);
    expect(step.studiedSeconds).toBe(0);
    const resumed = setRunning(step.timer, true, 20 * MINUTE);
    expect(shownSeconds(advance(resumed, 21 * MINUTE).timer)).toBe(14 * 60);
  });

  it('pauses instead of counting hours in which the laptop was closed', () => {
    const { timer } = run(pomodoro(), 10);
    const step = advance(timer, 8 * 60 * MINUTE);
    expect(step).toMatchObject({ studiedSeconds: 0, wasInterrupted: true, begun: null });
    expect(step.timer).toMatchObject({ isRunning: false, elapsed: 600, phase: 'focus' });
  });

  it('ignores a clock that was set back', () => {
    const { timer } = run(pomodoro(), 10);
    expect(advance(timer, 0).timer).toBe(timer);
  });

  it('can skip to the next phase', () => {
    expect(nextPhase(pomodoro())).toMatchObject({ phase: 'break', round: 1, elapsed: 0 });
    expect(nextPhase(nextPhase(pomodoro()))).toMatchObject({ phase: 'focus', round: 2 });
  });
});

describe('parseTimer', () => {
  it('reads what was stored, and nothing else', () => {
    expect(parseTimer(JSON.stringify(pomodoro()))).toEqual(pomodoro());
    expect(parseTimer(null)).toBeNull();
    expect(parseTimer('{')).toBeNull();
    expect(parseTimer('{"sessionId":"a"}')).toBeNull();
    expect(parseTimer(JSON.stringify({ ...pomodoro(), plan: 'unknown' }))).toBeNull();
  });
});
