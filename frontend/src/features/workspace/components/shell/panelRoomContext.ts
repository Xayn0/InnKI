import { createContext, use } from 'react';
import type { PanelRoom } from '../../model/panelRoom';

export interface PanelRooms {
  target: PanelRoom;

  settled: PanelRoom;
}

const NONE: PanelRoom = { left: 0, right: 0 };

export const PanelRoomContext = createContext<PanelRooms>({ target: NONE, settled: NONE });

export function usePanelRoomContext(): PanelRooms {
  return use(PanelRoomContext);
}
