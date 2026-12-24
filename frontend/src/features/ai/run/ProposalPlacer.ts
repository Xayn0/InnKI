/**
 * Puts the proposals of one run on the canvas, as ghosts or, with auto-accept, for good.
 *
 * Auto-accept covers new content only. Edits, replacements and erasures always wait for the user,
 * because they change what is already there, and a text in a PDF could talk the model into them.
 *
 * When a run erases something and writes a new version of it, in either order, both become one
 * replacement, so that the user has a single change to accept.
 */
import {
  getCanvas,
  rectsIntersect,
  type CanvasHandle,
  type Rect,
  type SceneData,
} from '@/features/canvas';
import type { RunContext } from '../context/buildRunContext';
import { proposalArea } from '../proposals/footprint';
import { insideArea, type Surroundings } from '../proposals/blockPlacement';
import { enclosingInterior } from '../proposals/innerBox';
import { materializeProposal, type ReplaceHint } from '../proposals/materializeProposal';
import { letterOf } from '../proposals/moveProposal';
import { findOriginal, targetOf } from '../proposals/originals';
import { isDocument, type PendingChange } from '../proposals/PendingProposal';
import { resolveContainer, resolveNeighbor } from '../proposals/resolveAnchor';
import type { CanvasProposal } from '../protocol';
import { getSession } from '../state/assistantStore';
import { useSettingsStore } from '../state/settingsStore';
import type { ProposalEffect } from '../state/thread';
import { announceChange } from './changePlaced';
import type { InputWatch } from './InputWatch';
import { acceptPending, addPending, takeBackPending } from './pendingChanges';
import { showOnCanvas, type PlacedResult } from './showResult';

type CanvasState = Omit<Surroundings, 'pending'>;
type WriteLike = Extract<CanvasProposal, { kind: 'write' | 'graph' | 'plot' }>;

/** What an erase of this run takes away, for the write that puts a new version there. */
interface ErasedInRun extends ReplaceHint {
  regionIds: readonly string[];
}

export class ProposalPlacer {
  private readonly documentId: string;
  private readonly context: RunContext;
  private readonly input: InputWatch;
  /** What the canvas looked like last. It is still needed when its tab is closed mid-run. */
  private lastSeen: CanvasState;
  /** By the id of the change, so that a new version of a result takes its place. */
  private readonly results = new Map<string, PlacedResult>();
  /** Erasures and writes of this run that did not become one replacement with each other. */
  private erased: ErasedInRun[] = [];
  private written: WriteLike[] = [];

  constructor(canvas: CanvasHandle, context: RunContext, input: InputWatch) {
    this.documentId = canvas.documentId;
    this.context = context;
    this.input = input;
    this.lastSeen = stateOf(canvas);
  }

  /**
   * Resolves to null when there is no new change to count: the proposal makes no sense any more, the
   * run was stopped, or it became one replacement with an earlier proposal.
   */
  async place(proposal: CanvasProposal, signal: AbortSignal): Promise<ProposalEffect | null> {
    if (proposal.kind === 'erase') return this.placeErase(proposal, signal);

    const erased = isWriteLike(proposal) ? this.findErased(proposal) : undefined;
    const result = await this.materialize(proposal, erased);
    if (!result || signal.aborted) return null;
    if (erased) this.erased = this.erased.filter((other) => other !== erased);
    else if (isWriteLike(proposal)) this.written.push(proposal);

    const { proposal: pending, takesBack } = result;
    if (!pending) {
      takeBackPending(this.documentId, takesBack);
      return 'canvas';
    }
    if (isDocument(pending)) {
      addPending(this.documentId, pending, takesBack);
      const { autoAccept } = useSettingsStore.getState();
      // Not awaited: a slow connection should not hold up the rest of the answer.
      if (autoAccept) void acceptPending(this.documentId, pending.id, { isAutomatic: true });
      return 'document';
    }
    this.addChange(proposal, pending, takesBack);
    return erased ? null : 'canvas';
  }

  /**
   * Makes sure the user sees what the run has put on the canvas. Call it once, at the end of the run:
   * following each result would push the user's own work, and the earlier results, out of view.
   */
  showResults(): void {
    const canvas = getCanvas(this.documentId);
    if (canvas) showOnCanvas(canvas, [...this.results.values()], this.input.isBusy());
  }

  private materialize(proposal: CanvasProposal, replacing?: ReplaceHint) {
    return materializeProposal(proposal, this.context, this.lookAround, undefined, replacing);
  }

  /** Shows a change as a ghost. With auto-accept, new content becomes part of the page at once. */
  private addChange(
    proposal: CanvasProposal,
    change: PendingChange,
    takesBack: readonly string[],
  ): void {
    addPending(this.documentId, change, takesBack);
    for (const id of takesBack) this.results.delete(id);
    // Without an open canvas, the change waits there for the user to come back.
    const canvas = getCanvas(this.documentId);
    if (canvas) {
      const scene = canvas.getScene();
      const area = proposalArea(change, scene);
      if (area) this.results.set(change.id, { area, anchor: this.anchorOf(proposal, scene) });
      const { autoAccept } = useSettingsStore.getState();
      if (autoAccept && isNewContent(change)) void acceptPending(this.documentId, change.id);
    }
    announceChange(this.documentId);
  }

  private async placeErase(
    proposal: Extract<CanvasProposal, { kind: 'erase' }>,
    signal: AbortSignal,
  ): Promise<ProposalEffect | null> {
    const { regionIds } = proposal;
    const original = findOriginal(regionIds, this.context, this.lookAround());
    const result = await this.materialize(proposal);
    if (!result || signal.aborted) return null;

    const { proposal: pending, takesBack } = result;
    const erased: ErasedInRun = {
      regionIds,
      target: targetOf(original.elements),
      takesBack: pending ? [pending.id] : [],
      area: original.area,
      letterHeight: letterOf(original),
    };
    const write = this.findWritten(erased);
    if (write) {
      const replacing = { ...erased, takesBack: [write.id, ...takesBack] };
      const isReplaced = await this.replaceWritten(write, replacing, signal);
      if (isReplaced || signal.aborted) return null;
    }

    this.erased.push(erased);
    if (pending && !isDocument(pending)) this.addChange(proposal, pending, takesBack);
    else takeBackPending(this.documentId, takesBack);
    return 'canvas';
  }

  /** Places a write of this run once more, now in the place of what the AI has erased after it. */
  private async replaceWritten(
    write: WriteLike,
    replacing: ReplaceHint,
    signal: AbortSignal,
  ): Promise<boolean> {
    const result = await this.materialize(write, replacing);
    if (!result?.proposal || isDocument(result.proposal) || signal.aborted) return false;
    // The user may have decided about it in the meantime.
    if (!this.arePending([write.id])) return false;
    this.written = this.written.filter((other) => other !== write);
    this.addChange(write, result.proposal, result.takesBack);
    return true;
  }

  /** The erase that `write` is the new version for, unless the user has decided about it. */
  private findErased(write: WriteLike): ErasedInRun | undefined {
    const isOnly = this.erased.length === 1;
    return this.erased.find(
      (erased) => this.arePending(erased.takesBack) && this.takesPlaceOf(write, erased, isOnly),
    );
  }

  /** The other way round. A write that is part of the page already stays a change of its own. */
  private findWritten(erased: ErasedInRun): WriteLike | undefined {
    const isOnly = this.written.length === 1;
    return this.written.findLast(
      (write) => this.arePending([write.id]) && this.takesPlaceOf(write, erased, isOnly),
    );
  }

  /**
   * Whether a write goes where something was erased: it names that, or is in the same frame. Unrelated
   * changes stay apart, or accepting the write would remove work that it is not about.
   */
  private takesPlaceOf(
    { anchor, placement }: WriteLike,
    { regionIds, target, area }: ErasedInRun,
    isOnly: boolean,
  ): boolean {
    if (anchor.regionId !== undefined && regionIds.includes(anchor.regionId)) return true;
    const isAnywhere = anchor.regionId === undefined && anchor.rect === undefined;
    // Without a target, only a pending result goes away, and none of the user's work.
    if (isOnly && (isAnywhere || target.length === 0)) return true;
    if (!area) return false;

    const { scene } = this.lookAround();
    const exceptIds = target.map(({ id }) => id);
    if (placement === 'inside') {
      const container = resolveContainer(anchor, this.context, scene)?.rect;
      const interior = insideArea(anchor, this.context, scene, exceptIds);
      if (container && rectsIntersect(container, area)) return true;
      if (interior && rectsIntersect(interior, area)) return true;
    }
    const frame = enclosingInterior(area, exceptIds, scene);
    const neighbor = resolveNeighbor(anchor, this.context, scene)?.rect;
    return Boolean(frame && neighbor && rectsIntersect(frame, neighbor));
  }

  private arePending(ids: readonly string[]): boolean {
    const { pending } = getSession(this.documentId);
    return ids.every((id) => pending.some((proposal) => proposal.id === id));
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

function isWriteLike(proposal: CanvasProposal): proposal is WriteLike {
  return proposal.kind === 'write' || proposal.kind === 'graph' || proposal.kind === 'plot';
}

function isNewContent({ kind }: PendingChange): boolean {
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
