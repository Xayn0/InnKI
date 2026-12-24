/**
 * Puts the proposals of one run on the canvas, as ghosts or, with auto-accept, for good.
 *
 * Auto-accept covers new content only. Edits, replacements and erasures always wait for the user,
 * because they change what is already there, and a text in a PDF could talk the model into them.
 */
import { getCanvas, type CanvasHandle, type Rect, type SceneData } from '@/features/canvas';
import type { RunContext } from '../context/buildRunContext';
import { proposalArea } from '../proposals/footprint';
import type { Surroundings } from '../proposals/blockPlacement';
import { materializeProposal } from '../proposals/materializeProposal';
import { isDocument, type PendingProposal } from '../proposals/PendingProposal';
import { resolveNeighbor } from '../proposals/resolveAnchor';
import type { CanvasProposal } from '../protocol';
import { getSession } from '../state/assistantStore';
import { useSettingsStore } from '../state/settingsStore';
import type { ProposalEffect } from '../state/thread';
import { announceChange } from './changePlaced';
import type { InputWatch } from './InputWatch';
import { acceptPending, addPending, takeBackPending } from './pendingChanges';
import { showOnCanvas, type PlacedResult } from './showResult';

type CanvasState = Omit<Surroundings, 'pending'>;

export class ProposalPlacer {
  private readonly documentId: string;
  private readonly context: RunContext;
  private readonly input: InputWatch;
  /** What the canvas looked like last. It is still needed when its tab is closed mid-run. */
  private lastSeen: CanvasState;
  private readonly results: PlacedResult[] = [];

  constructor(canvas: CanvasHandle, context: RunContext, input: InputWatch) {
    this.documentId = canvas.documentId;
    this.context = context;
    this.input = input;
    this.lastSeen = stateOf(canvas);
  }

  /** Resolves to null when the proposal no longer makes sense, or the run was stopped. */
  async place(proposal: CanvasProposal, signal: AbortSignal): Promise<ProposalEffect | null> {
    const result = await materializeProposal(proposal, this.context, this.lookAround);
    if (!result || signal.aborted) return null;
    const { proposal: pending, takesBack } = result;
    if (!pending) {
      takeBackPending(this.documentId, takesBack);
      return 'canvas';
    }
    addPending(this.documentId, pending, takesBack);
    const { autoAccept } = useSettingsStore.getState();
    if (isDocument(pending)) {
      // Not awaited: a slow connection should not hold up the rest of the answer.
      if (autoAccept) void acceptPending(this.documentId, pending.id, { isAutomatic: true });
      return 'document';
    }

    // Without an open canvas, the change waits there for the user to come back.
    const canvas = getCanvas(this.documentId);
    if (canvas) {
      const scene = canvas.getScene();
      const area = proposalArea(pending, scene);
      if (area) this.results.push({ area, anchor: this.anchorOf(proposal, scene) });
      if (autoAccept && isNewContent(pending)) void acceptPending(this.documentId, pending.id);
    }
    announceChange(this.documentId);
    return 'canvas';
  }

  /**
   * Makes sure the user sees what the run has put on the canvas. Call it once, at the end of the run:
   * following each result would push the user's own work, and the earlier results, out of view.
   */
  showResults(): void {
    const canvas = getCanvas(this.documentId);
    if (canvas) showOnCanvas(canvas, this.results, this.input.isBusy());
  }

  /** The work that new content was placed next to. All other changes are made to the work itself. */
  private anchorOf(proposal: CanvasProposal, scene: SceneData): Rect | null {
    if (!('anchor' in proposal)) return null;
    return resolveNeighbor(proposal.anchor, this.context, scene)?.rect ?? null;
  }

  private readonly lookAround = (): Surroundings => {
    const canvas = getCanvas(this.documentId);
    if (canvas) this.lastSeen = stateOf(canvas);
    return { ...this.lastSeen, pending: getSession(this.documentId).pending };
  };
}

function isNewContent({ kind }: PendingProposal): boolean {
  return kind === 'add' || kind === 'mark';
}

function stateOf(canvas: CanvasHandle): CanvasState {
  return {
    scene: canvas.getScene(),
    viewport: canvas.getReadableWorldRect(),
    zoom: canvas.getZoom(),
    corner: canvas.getPaperCorner() ?? undefined,
  };
}
