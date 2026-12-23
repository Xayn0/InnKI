/**
 * How much of the window the side panels take from the editors, in pixels. The panels lie on top of
 * the editors at both edges of the window, so an editor below one has to keep clear of it.
 */
export interface PanelRoom {
  left: number;
  right: number;
}

/** The part that one editor group has to give up: only the outer groups touch a panel. */
export function roomInGroup(
  { left, right }: PanelRoom,
  { isLeftmost, isRightmost }: { isLeftmost: boolean; isRightmost: boolean },
): PanelRoom {
  return { left: isLeftmost ? left : 0, right: isRightmost ? right : 0 };
}

/** How far the panels push the middle of what they leave free to the right. */
export function centerShift({ left, right }: PanelRoom): number {
  return (left - right) / 2;
}

/**
 * Where the divider of a split has to be for two equal halves, as a share of the window's width. It
 * then stays there: a panel that opens takes its room only from the group next to it.
 */
export function evenSplit(room: PanelRoom, windowWidth: number): number {
  return 0.5 + centerShift(room) / windowWidth;
}
