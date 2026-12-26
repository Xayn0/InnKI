export interface PanelRoom {
  left: number;
  right: number;
}

export function roomInGroup(
  { left, right }: PanelRoom,
  { isLeftmost, isRightmost }: { isLeftmost: boolean; isRightmost: boolean },
): PanelRoom {
  return { left: isLeftmost ? left : 0, right: isRightmost ? right : 0 };
}

export function centerShift({ left, right }: PanelRoom): number {
  return (left - right) / 2;
}

export function evenSplit(room: PanelRoom, windowWidth: number): number {
  return 0.5 + centerShift(room) / windowWidth;
}
