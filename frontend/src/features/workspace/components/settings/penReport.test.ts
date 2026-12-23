import { describe, expect, it } from 'vitest';
import { addSample, adviceFor, type PenReport, type PenSample } from './penReport';

function report(...samples: Array<Partial<PenSample>>): PenReport {
  const [first = {}, ...rest] = samples;
  const complete = (sample: Partial<PenSample>): PenSample => ({
    pointerType: 'pen',
    pressure: 0.5,
    buttons: 1,
    ...sample,
  });
  return rest.reduce<PenReport>(
    (current, sample) => addSample(current, complete(sample)),
    addSample(null, complete(first)),
  );
}

describe('addSample', () => {
  it('tells the side button and the eraser end apart', () => {
    expect(report({ buttons: 1 })).toMatchObject({ isSideButtonHeld: false, isEraserUsed: false });
    expect(report({ buttons: 2 })).toMatchObject({ isSideButtonHeld: true, isEraserUsed: false });
    expect(report({ buttons: 32 })).toMatchObject({ isSideButtonHeld: false, isEraserUsed: true });
  });

  it('recognizes an eraser button that only shows as a touch without pressure', () => {
    expect(
      report(
        { pressure: 0.2, timeStamp: 0 },
        { pressure: 0.6, timeStamp: 10 },
        { pressure: 0, buttons: 0, timeStamp: 20 },
        { pressure: 0, buttons: 1, timeStamp: 30 },
      ).isEraserUsed,
    ).toBe(true);
    // A brief zero-pressure dropout mid-stroke keeps writing, like PointerRouter.
    const dropout = [0.2, 0.6, 0.6, 0, 0, 0, 0, 0.5, 0.5, 0.5].map((pressure, index) => ({
      pressure,
      buttons: 1,
      timeStamp: index * 10,
    }));
    expect(report(...dropout).isEraserUsed).toBe(false);
    // Lifted, or a pen without any pressure.
    const lifted = report({ pressure: 0.2 }, { pressure: 0.6 }, { pressure: 0, buttons: 0 });
    expect(lifted.isEraserUsed).toBe(false);
    expect(report({ pressure: 0 }).isEraserUsed).toBe(false);
  });

  it('keeps the silent eraser latched when pressing down on the pad after hovering', () => {
    // Continuous hover-to-touch with the eraser button held.
    const continuous = report(
      { pressure: 0.2, timeStamp: 0 },
      { pressure: 0.6, timeStamp: 20 },
      { pressure: 0, buttons: 0, timeStamp: 40 },
      { pressure: 0, buttons: 1, timeStamp: 100 },
      { pressure: 0, buttons: 1, timeStamp: 130 },
      { pressure: 0.4, buttons: 1, timeStamp: 140 },
    );
    expect(continuous.isEraserUsed).toBe(true);

    // Brief lift (< 80 ms) while moving from hovering to touching.
    const acrossGap = addSample(continuous, {
      pointerType: 'pen',
      pressure: 0,
      buttons: 0,
      timeStamp: 150,
    });
    expect(acrossGap.isEraserUsed).toBe(false);
    const touchedAgain = addSample(acrossGap, {
      pointerType: 'pen',
      pressure: 0.5,
      buttons: 1,
      timeStamp: 190,
    });
    expect(touchedAgain.isEraserUsed).toBe(true);

    // Lifting and waiting > 80 ms returns to normal writing.
    const liftedLong = addSample(touchedAgain, {
      pointerType: 'pen',
      pressure: 0,
      buttons: 0,
      timeStamp: 200,
    });
    const normalWrite = addSample(liftedLong, {
      pointerType: 'pen',
      pressure: 0.4,
      buttons: 1,
      timeStamp: 350,
    });
    expect(normalWrite.isEraserUsed).toBe(false);
  });

  it('recognizes real pressure by its changes, and remembers it after the pen is lifted', () => {
    expect(report({ pressure: 0.5 }, { pressure: 0.5 }).hasRealPressure).toBe(false);
    // Hovering reports no pressure, which is not a change.
    expect(report({ pressure: 0 }, { pressure: 0.5 }).hasRealPressure).toBe(false);
    expect(report({ pressure: 0.2 }, { pressure: 0.6 }, { pressure: 0 })).toMatchObject({
      hasRealPressure: true,
      pressure: 0,
    });
  });

  it('starts over with another device', () => {
    const mouse = report({ pressure: 0.2 }, { pressure: 0.6 }, { pointerType: 'mouse' });
    expect(mouse).toMatchObject({ device: 'mouse', hasRealPressure: false });
  });
});

describe('adviceFor', () => {
  it('explains a pen that arrives as a mouse', () => {
    expect(adviceFor(report({ pointerType: 'mouse' }))).toContain('Windows Ink');
  });

  it('explains missing pressure, and has nothing to say about a pen that works', () => {
    expect(adviceFor(report({ pressure: 0.5 }))).toContain('pressure');
    expect(adviceFor(report({ pressure: 0.2 }, { pressure: 0.4 }))).toBeNull();
    expect(adviceFor(report({ pressure: 0 }))).toBeNull();
    expect(adviceFor(report({ pointerType: 'touch' }))).toBeNull();
  });
});
