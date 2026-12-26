import { nanoid } from 'nanoid';
import { pressureFor } from '@/features/canvas';
import type { InkColor, Point, StrokeElement } from '@/features/canvas/model/types';
import { lengthBetween, sampleCurve } from './curve';
import type { Hand } from './Hand';
import type { PenLine } from './line';

export interface Ink {
  color: InkColor;
  size: number;
  pressure?: number;

  letterHeight: number;
}

const SAMPLE_DISTANCE = 0.17;

const PRESSURE = 0.46;

const FIRMNESS = 0.24;

const THICKEST = 0.16;

const DOWNSTROKE = 0.13;

const LANDING = 0.82;
const LIFTING = 0.55;

const RESPONSE = 0.5;

export function toStrokes(lines: readonly PenLine[], wanted: Ink, hand: Hand): StrokeElement[] {
  const ink = legible(wanted);

  const id = nanoid();
  const createdAt = Date.now();
  return lines.map((line, index): StrokeElement => {
    const samples = sampleCurve(line.points, SAMPLE_DISTANCE * ink.letterHeight);
    const box = boundsOf(samples, ink.size);
    return {
      id: `${id}-${index}`,
      type: 'stroke',
      author: 'ai',
      createdAt,
      tool: 'pen',
      color: line.color ?? ink.color,
      size: ink.size,
      simulatePressure: false,
      ...box,
      points: withPressure(samples, box, ink.pressure + (line.firm ? FIRMNESS : 0), hand),
    };
  });
}

function legible({ pressure = PRESSURE, ...ink }: Ink) {
  const thickest = THICKEST * ink.letterHeight;
  const highest = pressureFor(thickest, ink.size);
  if (highest > 0) return { ...ink, pressure: Math.min(pressure, highest) };
  return { ...ink, size: thickest, pressure: 0.5 };
}

function boundsOf(samples: readonly Point[], size: number) {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { x, y } of samples) {
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x);
    bottom = Math.max(bottom, y);
  }
  return {
    x: round(left - size / 2),
    y: round(top - size / 2),
    width: round(right - left + size),
    height: round(bottom - top + size),
  };
}

function withPressure(
  samples: readonly Point[],
  origin: Point,
  base: number,
  hand: Hand,
): number[] {
  const level = base * (1 + hand.vary(0.12));
  const last = samples.length - 1;
  let pressure = level * LANDING;
  let before: Point | undefined;
  const points: number[] = [];
  samples.forEach((sample, index) => {
    const down = before ? (sample.y - before.y) / (lengthBetween(before, sample) || 1) : 0;

    const isLifting = last > 4 && index >= last - 1;
    const target = level * (isLifting ? LIFTING : 1) + down * DOWNSTROKE;
    pressure += (target - pressure) * RESPONSE;
    const clamped = Math.min(1, Math.max(0.05, pressure));
    points.push(round(sample.x - origin.x), round(sample.y - origin.y), round(clamped));
    before = sample;
  });
  return points;
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
