import { describe, expect, it } from 'vitest';
import { TouchGesture } from './TouchGesture';

const at = (x: number, y: number) => ({ x, y });

describe('TouchGesture taps', () => {
  it('recognizes two- and three-finger taps despite a small wobble', () => {
    const gesture = new TouchGesture();
    gesture.down(1, at(100, 100), 0);
    gesture.down(2, at(200, 100), 20);
    expect(gesture.move(1, at(103, 102), 60)).toBeNull();
    expect(gesture.up(1, 110)).toBeNull();
    expect(gesture.up(2, 130)).toMatchObject({ kind: 'tap', fingers: 2 });

    for (const id of [1, 2, 3]) gesture.down(id, at(id * 80, 100), 1000);
    gesture.up(1, 1080);
    gesture.up(2, 1090);
    expect(gesture.up(3, 1100)).toMatchObject({ kind: 'tap', fingers: 3 });
  });

  it('does not mistake a hand that settles on the screen for a tap', () => {
    const gesture = new TouchGesture();
    gesture.down(1, at(100, 100), 0);
    gesture.down(2, at(140, 130), 130);
    gesture.up(1, 200);
    expect(gesture.up(2, 220)).toBeNull();
  });

  it('does not mistake a rest or a pinch for a tap', () => {
    const gesture = new TouchGesture();
    gesture.down(1, at(100, 100), 0);
    expect(gesture.up(1, 900)).toBeNull();

    gesture.down(1, at(100, 100), 1000);
    gesture.down(2, at(200, 100), 1000);
    gesture.move(2, at(260, 100), 1050);
    gesture.up(1, 1100);
    expect(gesture.up(2, 1100)).toMatchObject({ kind: 'release' });
  });
});

describe('TouchGesture pan and pinch', () => {
  it('follows one finger exactly once it left the slop, without a jump', () => {
    const gesture = new TouchGesture();
    gesture.down(1, at(100, 100), 0);
    expect(gesture.move(1, at(104, 100), 10)).toBeNull();
    expect(gesture.move(1, at(115, 100), 20)).toBeNull();
    expect(gesture.move(1, at(125, 90), 30)).toMatchObject({ pan: { x: 10, y: -10 }, scale: 1 });
  });

  it('zooms by the change of finger distance around the point between them', () => {
    const gesture = new TouchGesture();
    gesture.down(1, at(100, 100), 0);
    gesture.down(2, at(300, 100), 0);
    gesture.move(2, at(320, 100), 10);
    const move = gesture.move(2, at(540, 100), 20);
    expect(move?.scale).toBeCloseTo(2);
    expect(move?.center).toEqual({ x: 320, y: 100 });
  });

  it('keeps panning without a jump when one of two fingers lifts', () => {
    const gesture = new TouchGesture();
    gesture.down(1, at(100, 100), 0);
    gesture.down(2, at(300, 100), 0);
    gesture.move(1, at(150, 100), 10);
    gesture.up(2, 20);
    expect(gesture.move(1, at(160, 105), 30)).toMatchObject({ pan: { x: 10, y: 5 }, scale: 1 });
  });

  it('reports the release speed of a flick, and none after holding still', () => {
    const flick = new TouchGesture();
    flick.down(1, at(0, 0), 0);
    for (let step = 1; step <= 10; step++) flick.move(1, at(step * 20, 0), step * 10);
    const end = flick.up(1, 100);
    expect(end?.kind === 'release' && end.velocity.x).toBeCloseTo(2, 0);

    const held = new TouchGesture();
    held.down(1, at(0, 0), 0);
    for (let step = 1; step <= 10; step++) held.move(1, at(step * 20, 0), step * 10);
    expect(held.up(1, 600)).toEqual({ kind: 'release', velocity: { x: 0, y: 0 } });
  });
});
