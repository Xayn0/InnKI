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

export interface StrokeOptions {
  exact?: boolean;
}

const SAMPLE_DISTANCE = 0.17;

const PRESSURE = 0.46;

const FIRMNESS = 0.24;

const THICKEST = 0.16;

const DOWNSTROKE = 0.13;

const LANDING = 0.82;
const LIFTING = 0.55;

const RESPONSE = 0.5;

export function toStrokes(
  lines: readonly PenLine[],
  wanted: Ink,
  hand: Hand,
  options?: StrokeOptions,
): StrokeElement[] {
  const exact = options?.exact === true;
  const ink = exact ? { ...wanted, pressure: wanted.pressure ?? 0.5 } : legible(wanted);

  const id = nanoid();
  const createdAt = Date.now();
  return lines.map((line, index): StrokeElement => {
    const strokeSize =
      line.strokeWidth !== undefined && Number.isFinite(line.strokeWidth) && line.strokeWidth > 0
        ? line.strokeWidth
        : ink.size;
    const sampleStep = exact ? Math.max(1.5, strokeSize * 0.6) : SAMPLE_DISTANCE * ink.letterHeight;
    const samples = sampleCurve(line.points, sampleStep);
    const box = boundsOf(samples, strokeSize);
    const points = exact
      ? uniformPressure(samples, box, ink.pressure)
      : withPressure(samples, box, ink.pressure + (line.firm ? FIRMNESS : 0), hand);
    const opacity =
      line.opacity !== undefined && Number.isFinite(line.opacity) && line.opacity >= 0
        ? Math.min(1, line.opacity)
        : undefined;
    return {
      id: `${id}-${index}`,
      type: 'stroke',
      author: 'ai',
      createdAt,
      tool: line.tool ?? 'pen',
      color: line.color ?? ink.color,
      size: strokeSize,
      ...(opacity !== undefined ? { opacity } : {}),
      simulatePressure: false,
      ...box,
      points,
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

function uniformPressure(samples: readonly Point[], origin: Point, base: number): number[] {
  const clamped = round(Math.min(1, Math.max(0.05, base)));
  const points: number[] = [];
  for (const sample of samples) {
    points.push(round(sample.x - origin.x), round(sample.y - origin.y), clamped);
  }
  return points;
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
