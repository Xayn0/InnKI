import { createContext, use } from 'react';
import type { PanelRoom } from '../../model/panelRoom';

/** What the side panels cover, for the editors below them. See usePanelRooms. */
export interface PanelRooms {
  /** Once every panel has arrived where it is going. Tabs and toolbars glide there with it. */
  target: PanelRoom;
  /**
   * What the canvases leave free. It changes only once per slide, while the panel covers the change,
   * because a canvas has to be painted again for every new size.
   */
  settled: PanelRoom;
}

const NONE: PanelRoom = { left: 0, right: 0 };

export const PanelRoomContext = createContext<PanelRooms>({ target: NONE, settled: NONE });

export function usePanelRoomContext(): PanelRooms {
  return use(PanelRoomContext);
}
