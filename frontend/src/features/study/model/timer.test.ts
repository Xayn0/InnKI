import { describe, expect, it } from 'vitest';
import {
  advance,
  finishBreak,
  isBreakWaiting,
  nextPhase,
  parseTimer,
  setBreakTarget,
  setRunning,
  shownSeconds,
  startMidSessionBreak,
  startReadyBreak,
  startStandaloneBreak,
  startTimer,
} from './timer';

const MINUTE = 60 * 1000;
const pomodoro = () => startTimer('session', 'pomodoro', 0);

/** As the app does it: in small steps. */
function run(timer: ReturnType<typeof startTimer>, minutes: number, stepMs = 1000) {
  let studied = 0;
  let breakTime = 0;
  const events: string[] = [];
  const start = timer.countedUntil;
  for (let now = start + stepMs; now <= start + minutes * MINUTE; now += stepMs) {
    const step = advance(timer, now);
    timer = step.timer;
    studied += step.studiedSeconds;
    breakTime += step.breakSeconds;
    if (step.focusFinished) events.push('focus-finished');
    if (step.breakBeep) events.push(`beep:${step.breakBeep}`);
    if (step.breakTargetReached) events.push('target-reached');
  }
  return { timer, studied, breakTime, events };
}

describe('timer', () => {
  it('stops at a waiting break prompt when pomodoro focus ends (never auto-starts break)', () => {
    const { timer, studied, events } = run(pomodoro(), 31);
    expect(events).toEqual(['focus-finished']);
    expect(isBreakWaiting(timer)).toBe(true);
    expect(timer).toMatchObject({
      phase: 'break',
      round: 1,
      elapsed: 0,
      isRunning: false,
      breakKind: 'planned',
      breakTargetSeconds: 5 * 60,
    });
    expect(studied).toBe(25 * 60);
    expect(shownSeconds(timer)).toBe(0);
  });

  it('uses the longer break target after every fourth round', () => {
    const fourth = { ...pomodoro(), round: 4 };
    const { timer } = run(fourth, 26);
    expect(isBreakWaiting(timer)).toBe(true);
    expect(timer.breakTargetSeconds).toBe(15 * 60);
  });

  it('is exact when a page in the background ticks only once a minute', () => {
    const { timer, studied, events } = run(pomodoro(), 27, 45 * 1000);
    expect(studied).toBe(25 * 60);
    expect(events).toEqual(['focus-finished']);
    expect(isBreakWaiting(timer)).toBe(true);
  });

  it('counts breaks upward, beeps every half of the break target, and never auto-starts study', () => {
    const started = startStandaloneBreak(0, 'b-1', 5 * 60);
    const { timer, studied, breakTime, events } = run(started, 8);
    expect(studied).toBe(0);
    expect(breakTime).toBe(8 * 60);
    expect(shownSeconds(timer)).toBe(8 * 60);
    expect(timer.isRunning).toBe(true);
    // 2:30 (half), 5:00 (target), 7:30 (half).
    expect(events).toEqual(['beep:half', 'beep:target', 'target-reached', 'beep:half']);
  });

  it('pauses focus on a mid-session break and resumes at the saved elapsed time', () => {
    const mid = startMidSessionBreak(run(pomodoro(), 10).timer, 10 * MINUTE, 'b-mid');
    expect(mid).toMatchObject({
      phase: 'break',
      breakKind: 'mid-session',
      resumeFocusElapsed: 10 * 60,
      isRunning: true,
    });
    const afterBreak = run(mid, 3).timer;
    expect(shownSeconds(afterBreak)).toBe(3 * 60);
    // Ending break without startFocus pauses back on focus; never auto-starts.
    const pausedBack = finishBreak(afterBreak, 13 * MINUTE, { startFocus: false });
    expect(pausedBack).toMatchObject({
      phase: 'focus',
      round: 1,
      elapsed: 10 * 60,
      isRunning: false,
    });
    // Clicking Continue studying resumes right at 15:00 left.
    const resumed = finishBreak(afterBreak, 13 * MINUTE, { startFocus: true });
    expect(resumed).toMatchObject({ phase: 'focus', elapsed: 10 * 60, isRunning: true });
    expect(shownSeconds(resumed!)).toBe(15 * 60);
  });

  it('starts a waiting planned break when clicked and advances round on end', () => {
    const waiting = run(pomodoro(), 25).timer;
    const runningBreak = startReadyBreak(waiting, 25 * MINUTE, 'b-plan');
    expect(runningBreak).toMatchObject({ phase: 'break', isRunning: true, breakId: 'b-plan' });
    expect(finishBreak(runningBreak, 30 * MINUTE, { startFocus: false })).toMatchObject({
      phase: 'focus',
      round: 2,
      elapsed: 0,
      isRunning: false,
    });
  });

  it('re-baselines beep counter when break target changes mid-break', () => {
    const at6Min = run(startStandaloneBreak(0, 'b-1', 5 * 60), 6).timer;
    const changed = setBreakTarget(at6Min, 10 * 60);
    // 6 min / 5 min half = 1 already passed, so no immediate burst of old half-beeps.
    expect(changed.beepedHalves).toBe(1);
    const { events } = run(changed, 5);
    expect(events).toEqual(['beep:target', 'target-reached']);
  });

  it('counts up without an end in freestyle', () => {
    const { timer, studied, events } = run(startTimer('session', 'freestyle', 0), 200);
    expect(events).toEqual([]);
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
    expect(step).toMatchObject({ studiedSeconds: 0, wasInterrupted: true, focusFinished: false });
    expect(step.timer).toMatchObject({ isRunning: false, elapsed: 600, phase: 'focus' });
  });

  it('ignores a clock that was set back', () => {
    const { timer } = run(pomodoro(), 10);
    expect(advance(timer, 0).timer).toBe(timer);
  });

  it('nextPhase never auto-starts', () => {
    const breakPrompt = nextPhase(pomodoro());
    expect(breakPrompt).toMatchObject({ phase: 'break', round: 1, elapsed: 0, isRunning: false });
    expect(nextPhase(breakPrompt)).toMatchObject({
      phase: 'focus',
      round: 2,
      elapsed: 0,
      isRunning: false,
    });
  });
});

describe('parseTimer', () => {
  it('reads stored focus and standalone break timers, and rejects invalid ones', () => {
    expect(parseTimer(JSON.stringify(pomodoro()))).toEqual(pomodoro());
    const standalone = startStandaloneBreak(100, 'b-1');
    expect(parseTimer(JSON.stringify(standalone))).toEqual(standalone);
    expect(parseTimer(null)).toBeNull();
    expect(parseTimer('{')).toBeNull();
    expect(parseTimer('{"sessionId":"a"}')).toBeNull();
    expect(parseTimer(JSON.stringify({ ...pomodoro(), sessionId: null }))).toBeNull();
    expect(parseTimer(JSON.stringify({ ...pomodoro(), plan: 'unknown' }))).toBeNull();
  });
});
