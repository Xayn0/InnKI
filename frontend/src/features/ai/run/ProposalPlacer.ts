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
import { announceChange, type InputWatch } from './runBridge';
import { acceptPending, addPending, takeBackPending } from './pendingChanges';
import { showOnCanvas, type PlacedResult } from './showResult';

type CanvasState = Omit<Surroundings, 'pending'>;
type WriteLike = Extract<CanvasProposal, { kind: 'write' | 'graph' | 'plot' }>;

interface ErasedInRun extends ReplaceHint {
  regionIds: readonly string[];
}

export class ProposalPlacer {
  private readonly documentId: string;
  private readonly context: RunContext;
  private readonly input: InputWatch;

  private lastSeen: CanvasState;

  private readonly results = new Map<string, PlacedResult>();

  private erased: ErasedInRun[] = [];
  private written: WriteLike[] = [];

  constructor(canvas: CanvasHandle, context: RunContext, input: InputWatch) {
    this.documentId = canvas.documentId;
    this.context = context;
    this.input = input;
    this.lastSeen = stateOf(canvas);
  }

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

      if (autoAccept) void acceptPending(this.documentId, pending.id, { isAutomatic: true });
      return 'document';
    }
    this.addChange(proposal, pending, takesBack);
    return erased ? null : 'canvas';
  }

  showResults(): void {
    const canvas = getCanvas(this.documentId);
    if (canvas) showOnCanvas(canvas, [...this.results.values()], this.input.isBusy());
  }

  private materialize(proposal: CanvasProposal, replacing?: ReplaceHint) {
    return materializeProposal(proposal, this.context, this.lookAround, undefined, replacing);
  }

  private addChange(
    proposal: CanvasProposal,
    change: PendingChange,
    takesBack: readonly string[],
  ): void {
    addPending(this.documentId, change, takesBack);
    for (const id of takesBack) this.results.delete(id);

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

  private async replaceWritten(
    write: WriteLike,
    replacing: ReplaceHint,
    signal: AbortSignal,
  ): Promise<boolean> {
    const result = await this.materialize(write, replacing);
    if (!result?.proposal || isDocument(result.proposal) || signal.aborted) return false;

    if (!this.arePending([write.id])) return false;
    this.written = this.written.filter((other) => other !== write);
    this.addChange(write, result.proposal, result.takesBack);
    return true;
  }

  private findErased(write: WriteLike): ErasedInRun | undefined {
    const isOnly = this.erased.length === 1;
    return this.erased.find(
      (erased) => this.arePending(erased.takesBack) && this.takesPlaceOf(write, erased, isOnly),
    );
  }

  private findWritten(erased: ErasedInRun): WriteLike | undefined {
    const isOnly = this.written.length === 1;
    return this.written.findLast(
      (write) => this.arePending([write.id]) && this.takesPlaceOf(write, erased, isOnly),
    );
  }

  private takesPlaceOf(
    { anchor, placement }: WriteLike,
    { regionIds, target, area }: ErasedInRun,
    isOnly: boolean,
  ): boolean {
    if (anchor.regionId !== undefined && regionIds.includes(anchor.regionId)) return true;
    const isAnywhere = anchor.regionId === undefined && anchor.rect === undefined;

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
