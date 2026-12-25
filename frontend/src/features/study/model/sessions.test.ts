import { describe, expect, it } from 'vitest';
import { booked, daysAgo, HOUR, MINUTE, NOON, timed } from '../testing/fixtures';
import { dayKey } from './days';
import {
  currentSession,
  findOverlap,
  nextSession,
  sessionToReview,
  startableSession,
  statusOf,
  summarizeDays,
} from './sessions';

const now = NOON.getTime();
const goals = [{ text: 'Sheet 3', isReached: null, note: '' }];

describe('statusOf', () => {
  it.each([
    ['upcoming', booked(now + HOUR)],
    ['running', booked(now - 10 * MINUTE, 5)],
    ['done', booked(now - 3 * HOUR, 30)],
    // Enough is enough, although it still goes on.
    ['done', booked(now - 40 * MINUTE, 35)],
    ['partly', booked(now - 3 * HOUR, 29)],
    ['missed', booked(now - 3 * HOUR, 0.5)],
    ['missed', booked(now - 3 * HOUR)],
    ['partly', booked(now - 20 * MINUTE, 10, { reviewedAt: NOON.toISOString() })],
  ])('is %s', (status, session) => {
    expect(statusOf(session, now)).toBe(status);
  });
});

describe('finding a session', () => {
  const running = booked(now - 10 * MINUTE);
  const soon = booked(now + 10 * MINUTE);
  const later = booked(now + 5 * HOUR);

  it('counts time for the one that goes on', () => {
    expect(currentSession([later, running], now)).toBe(running);
    expect(currentSession([later, soon], now)).toBeNull();
    const reviewed = { ...running, reviewedAt: NOON.toISOString() };
    expect(currentSession([reviewed], now)).toBeNull();
  });

  it('can start one a little early', () => {
    expect(startableSession([later, soon], now)).toBe(soon);
    expect(startableSession([later], now)).toBeNull();
  });

  it('knows what comes next', () => {
    expect(nextSession([later, soon, booked(now - 5 * HOUR)], now)).toBe(soon);
    expect(nextSession([timed(now + HOUR, 0)], now)).toBeNull();
  });

  it('asks only about goals of sessions that took place', () => {
    const over = booked(now - 3 * HOUR, 40, { goals });
    const missed = booked(now - 2 * HOUR, 0, { goals });
    expect(sessionToReview([over, missed, booked(now - 5 * HOUR, 50)], now)).toBe(over);
    expect(sessionToReview([missed], now)).toBeNull();
  });
});

describe('findOverlap', () => {
  const lecture = booked(now + 2 * HOUR);
  const at = (hours: number, minutes = 60) => ({
    startsAt: new Date(now + hours * HOUR),
    minutes,
  });

  it('finds what lies in the same time', () => {
    expect(findOverlap([lecture], at(1.5), now)).toBe(lecture);
    expect(findOverlap([lecture], at(0, 600), now)).toBe(lecture);
  });

  it('allows one right after the other, and the session itself', () => {
    expect(findOverlap([lecture], at(1), now)).toBeNull();
    expect(findOverlap([lecture], at(3), now)).toBeNull();
    expect(findOverlap([lecture], { ...at(2), id: lecture.id }, now)).toBeNull();
  });
});

describe('summarizeDays', () => {
  const statusOn = (...sessions: Parameters<typeof summarizeDays>[0]) =>
    summarizeDays(sessions, now).get(dayKey(sessions[0]?.startsAt ?? NOON))?.status;

  it('is green, half green or red for what was booked', () => {
    expect(statusOn(booked(daysAgo(1, 9), 60))).toBe('done');
    expect(statusOn(booked(daysAgo(1, 9), 10))).toBe('partly');
    expect(statusOn(booked(daysAgo(1, 9)))).toBe('missed');
  });

  it('is gray when nothing was booked, however much was studied', () => {
    expect(statusOn(timed(daysAgo(1, 9), 120))).toBe('none');
  });

  it('judges a day with several sessions by most of them', () => {
    const [kept, missed] = [booked(daysAgo(1, 9), 60), booked(daysAgo(1, 14))];
    expect(statusOn(kept, missed)).toBe('done');
    expect(statusOn(kept, missed, booked(daysAgo(1, 18)))).toBe('partly');
  });

  it('leaves out what is still ahead today', () => {
    expect(statusOn(booked(now + HOUR))).toBe('ahead');
    expect(statusOn(booked(daysAgo(0, 8), 60), booked(now + HOUR))).toBe('done');
  });

  it('adds up all time of a day', () => {
    const days = summarizeDays([booked(daysAgo(1, 9), 60), timed(daysAgo(1, 20), 30)], now);
    expect(days.get(dayKey(daysAgo(1, 9)))?.studiedSeconds).toBe(90 * 60);
  });
});
