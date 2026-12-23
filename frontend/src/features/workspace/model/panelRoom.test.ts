import { describe, expect, it } from 'vitest';
import { centerShift, evenSplit, roomInGroup } from './panelRoom';

const ROOM = { left: 250, right: 350 };

describe('roomInGroup', () => {
  it('takes the room of a panel only from the group beside it', () => {
    const both = { isLeftmost: true, isRightmost: true };
    expect(roomInGroup(ROOM, both)).toEqual(ROOM);
    expect(roomInGroup(ROOM, { ...both, isRightmost: false })).toEqual({ left: 250, right: 0 });
    expect(roomInGroup(ROOM, { ...both, isLeftmost: false })).toEqual({ left: 0, right: 350 });
  });
});

describe('centerShift', () => {
  it('moves the middle away from the wider panel', () => {
    expect(centerShift(ROOM)).toBe(-50);
    expect(centerShift({ left: 250, right: 0 })).toBe(125);
  });
});

describe('evenSplit', () => {
  it('leaves both groups the same width', () => {
    const windowWidth = 1600;
    const divider = evenSplit(ROOM, windowWidth) * windowWidth;
    expect(divider - ROOM.left).toBe(windowWidth - ROOM.right - divider);
  });
});
