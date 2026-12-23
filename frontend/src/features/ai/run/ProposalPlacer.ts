/** Puts the proposals of one run on the canvas, as ghosts or, with auto-accept, for good. */
import { getCanvas, type CanvasHandle } from '@/features/canvas';
import type { RunContext } from '../context/buildRunContext';
import { proposalArea } from '../proposals/footprint';
import { materializeProposal, type Surroundings } from '../proposals/materializeProposal';
import type { CanvasProposal } from '../protocol';
import { getSession } from '../state/assistantStore';
import { useSettingsStore } from '../state/settingsStore';
import type { InputWatch } from './InputWatch';
import { acceptPending, addPending } from './pendingChanges';
import { showOnCanvas } from './showResult';

type CanvasState = Omit<Surroundings, 'pending'>;

export class ProposalPlacer {
  private readonly documentId: string;
  private readonly context: RunContext;
  private readonly input: InputWatch;
  /** What the canvas looked like last. It is still needed when its tab is closed mid-run. */
  private lastSeen: CanvasState;

  constructor(canvas: CanvasHandle, context: RunContext, input: InputWatch) {
    this.documentId = canvas.documentId;
    this.context = context;
    this.input = input;
    this.lastSeen = stateOf(canvas);
  }

  /** Resolves to false when the proposal no longer makes sense and was dropped. */
  async place(proposal: CanvasProposal): Promise<boolean> {
    const pending = await materializeProposal(proposal, this.context, this.lookAround);
    if (!pending) return false;
    addPending(this.documentId, pending);

    // Without an open canvas, the change waits there for the user to come back.
    const canvas = getCanvas(this.documentId);
    if (canvas) {
      const area = proposalArea(pending, canvas.getScene());
      if (useSettingsStore.getState().autoAccept) acceptPending(this.documentId, pending.id);
      if (area) showOnCanvas(canvas, area, this.input.isBusy());
    }
    return true;
  }

  private readonly lookAround = (): Surroundings => {
    const canvas = getCanvas(this.documentId);
    if (canvas) this.lastSeen = stateOf(canvas);
    return { ...this.lastSeen, pending: getSession(this.documentId).pending };
  };
}

function stateOf(canvas: CanvasHandle): CanvasState {
  return {
    scene: canvas.getScene(),
    viewport: canvas.getReadableWorldRect(),
    zoom: canvas.getZoom(),
  };
}
