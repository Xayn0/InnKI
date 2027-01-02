import {
  getCanvas,
  pickElements,
  rectBottom,
  rectDistance,
  rectsIntersect,
  rectUnion,
  type CanvasHandle,
  type Rect,
  type SceneData,
} from '@/features/canvas';
import type { RunContext } from '../context/buildRunContext';
import { resolveRegionOrSection } from '../context/resolveId';
import { proposalArea } from '../proposals/footprint';
import { insideArea, type Surroundings } from '../proposals/blockPlacement';
import { USUAL_LETTER } from '../proposals/handwritingNear';
import { enclosingInterior } from '../proposals/innerBox';
import { materializeProposal, type ReplaceHint } from '../proposals/materializeProposal';
import { letterOf } from '../proposals/moveProposal';
import { findOriginal, targetOf } from '../proposals/originals';
import {
  isDocument,
  type PendingChange,
  type PendingProposal,
  type TargetElement,
} from '../proposals/PendingProposal';
import { resolveAnchor, resolveContainer, resolveNeighbor } from '../proposals/resolveAnchor';
import type { Anchor, CanvasProposal } from '../protocol';
import { getSession } from '../state/assistantStore';
import { useSettingsStore } from '../state/settingsStore';
import type { ProposalEffect } from '../state/thread';
import { announceChange, type InputWatch } from './runBridge';
import { acceptPending, addPending, takeBackPending } from './pendingChanges';
import { showOnCanvas, type PlacedResult } from './showResult';

type CanvasState = Omit<Surroundings, 'pending'>;
type WriteLike = Extract<CanvasProposal, { kind: 'write' | 'graph' | 'plot' | 'sketch' }>;

interface ErasedInRun extends ReplaceHint {
  regionIds: readonly string[];
  ownerId?: string;
}

const ADJACENT_REACH = 120;
const STACK_GAP_RATIO = 0.8;
const MIN_STACK_GAP = 12;
const MAX_STACK_GAP = 40;

export class ProposalPlacer {
  private readonly documentId: string;
  private readonly context: RunContext;
  private readonly input: InputWatch;

  private lastSeen: CanvasState;

  private readonly results = new Map<string, PlacedResult>();
  private readonly deferredAutoAccept = new Set<string>();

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

    const overlay = isOverlayProposal(proposal);
    const erased =
      isWriteLike(proposal) && !overlay
        ? this.findErased(proposal)
        : proposal.kind === 'move'
          ? this.findErasedForMove(proposal)
          : undefined;
    const replacing =
      proposal.kind === 'move' && erased
        ? {
            ...erased,
            target: [],
            takesBack: [],
            exceptIds: erased.exceptIds ?? erased.target.map(({ id }) => id),
          }
        : erased;
    const result = await this.materialize(proposal, replacing);
    if (!result || signal.aborted) return null;

    const { proposal: pending, takesBack } = result;
    if (!pending) {
      this.takeBack(takesBack);
      return 'canvas';
    }
    if (isDocument(pending)) {
      addPending(this.documentId, pending, takesBack);
      const { autoAccept } = useSettingsStore.getState();

      if (autoAccept) void acceptPending(this.documentId, pending.id, { isAutomatic: true });
      return 'document';
    }

    if (proposal.kind === 'move') {
      if (erased) this.advanceErased(erased, pending);
      this.addChange(proposal, pending, takesBack, false);
      return 'canvas';
    }

    const isReplacingUserWork = Boolean(
      erased && (erased.target.length > 0 || (erased.exceptIds?.length ?? 0) > 0),
    );
    const wasClaimed = Boolean(erased?.ownerId);
    if (erased) this.advanceErased(erased, pending);
    else if (isWriteLike(proposal) && !overlay) this.written.push(proposal);

    this.addChange(proposal, pending, takesBack, !isReplacingUserWork);
    return erased && !wasClaimed ? null : 'canvas';
  }

  flushAutoAccept(): void {
    if (this.deferredAutoAccept.size === 0) return;
    const ids = [...this.deferredAutoAccept];
    this.deferredAutoAccept.clear();
    if (!useSettingsStore.getState().autoAccept) return;
    for (const id of ids) {
      const { pending } = getSession(this.documentId);
      const change = pending.find((proposal) => proposal.id === id);
      if (change && !isDocument(change) && isNewContent(change)) {
        void acceptPending(this.documentId, id, { isAutomatic: true });
      }
    }
  }

  showResults(): void {
    const canvas = getCanvas(this.documentId);
    if (canvas) showOnCanvas(canvas, [...this.results.values()], this.input.isBusy());
  }

  private materialize(proposal: CanvasProposal, replacing?: ReplaceHint) {
    return materializeProposal(proposal, this.context, this.lookAround, undefined, replacing);
  }

  private takeBack(takesBack: readonly string[]): void {
    takeBackPending(this.documentId, takesBack);
    for (const id of takesBack) {
      this.results.delete(id);
      this.deferredAutoAccept.delete(id);
    }
  }

  private addChange(
    proposal: CanvasProposal,
    change: PendingChange,
    takesBack: readonly string[],
    allowAutoAccept = true,
  ): void {
    addPending(this.documentId, change, takesBack);
    for (const id of takesBack) {
      this.results.delete(id);
      this.deferredAutoAccept.delete(id);
    }

    const canvas = getCanvas(this.documentId);
    if (canvas) {
      const scene = canvas.getScene();
      const area = proposalArea(change, scene);
      if (area) this.results.set(change.id, { area, anchor: this.anchorOf(proposal, scene) });
      const { autoAccept } = useSettingsStore.getState();
      if (autoAccept && allowAutoAccept && isNewContent(change)) {
        this.deferredAutoAccept.add(change.id);
      } else {
        this.deferredAutoAccept.delete(change.id);
      }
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
    const removedElements =
      pending?.kind === 'erase' ? pickElements(this.lookAround().scene, pending.elementIds) : [];
    const erased: ErasedInRun = {
      regionIds,
      target: targetOf(removedElements.length > 0 ? removedElements : original.elements),
      takesBack: pending ? [pending.id] : [],
      area: original.area,
      letterHeight: letterOf(original),
    };
    const writes = this.findWritten(erased);
    if (writes.length > 0) {
      const isReplaced = await this.replaceWritten(writes, erased, takesBack, signal);
      if (isReplaced || signal.aborted) return null;
    }

    if (erased.target.length > 0 && pending && !isDocument(pending) && erased.area) {
      const other = this.erased.find((entry) => {
        if (entry.ownerId || entry.target.length === 0 || !entry.area) return false;
        if (!this.arePending(entry.takesBack)) return false;
        const reach = Math.max(
          ADJACENT_REACH,
          Math.max(entry.letterHeight ?? USUAL_LETTER, erased.letterHeight ?? USUAL_LETTER) * 5,
        );
        return rectDistance(entry.area, erased.area!) <= reach;
      });
      if (other && other.area) {
        const combinedTarget: TargetElement[] = [
          ...new Map([...other.target, ...erased.target].map((t) => [t.id, t])).values(),
        ];
        const combinedElementIds = combinedTarget.map(({ id }) => id);
        const combinedRegionIds = [...new Set([...other.regionIds, ...erased.regionIds])];
        const combinedArea = rectUnion([other.area, erased.area]);
        const combinedElements = pickElements(this.lookAround().scene, combinedElementIds);
        const merged: ErasedInRun = {
          regionIds: combinedRegionIds,
          target: combinedTarget,
          takesBack: [proposal.id],
          area: combinedArea,
          letterHeight: letterOf({
            elements: combinedElements,
            pending: [],
            area: combinedArea,
          }),
        };
        const combinedPending: PendingChange = {
          id: proposal.id,
          kind: 'erase',
          elementIds: combinedElementIds,
        };
        this.erased = this.erased.map((entry) => (entry === other ? merged : entry));
        this.addChange(proposal, combinedPending, [...other.takesBack, ...takesBack]);
        return null;
      }
    }

    this.erased.push(erased);
    if (pending && !isDocument(pending)) this.addChange(proposal, pending, takesBack);
    else this.takeBack(takesBack);
    return 'canvas';
  }

  private async replaceWritten(
    writes: readonly WriteLike[],
    erased: ErasedInRun,
    eraseTakesBack: readonly string[],
    signal: AbortSignal,
  ): Promise<boolean> {
    const [first, ...rest] = writes;
    if (!first) return false;
    const isReplacement = erased.target.length > 0;
    const firstHint: ReplaceHint = { ...erased, takesBack: [first.id, ...eraseTakesBack] };
    const firstResult = await this.materialize(first, firstHint);
    if (!firstResult?.proposal || isDocument(firstResult.proposal) || signal.aborted) return false;
    if (!this.arePending([first.id])) return false;

    this.written = this.written.filter((other) => other !== first);
    this.addChange(first, firstResult.proposal, firstResult.takesBack, !isReplacement);

    const exceptIds = erased.target.map(({ id }) => id);
    const gap = stackGap(erased.letterHeight);
    let lastArea = this.areaOfChange(firstResult.proposal);

    for (const write of rest) {
      if (!this.arePending([write.id])) continue;
      const hint: ReplaceHint = {
        target: [],
        exceptIds,
        takesBack: [write.id],
        area: nextStackedArea(erased.area, lastArea, gap),
        letterHeight: erased.letterHeight,
      };
      const nextResult = await this.materialize(write, hint);
      if (!nextResult?.proposal || isDocument(nextResult.proposal) || signal.aborted) break;
      if (!this.arePending([write.id])) continue;
      this.written = this.written.filter((other) => other !== write);
      this.addChange(write, nextResult.proposal, nextResult.takesBack, !isReplacement);
      lastArea = this.areaOfChange(nextResult.proposal) ?? lastArea;
    }

    this.erased.push({
      regionIds: erased.regionIds,
      target: [],
      exceptIds,
      takesBack: [],
      area: nextStackedArea(erased.area, lastArea, gap),
      letterHeight: erased.letterHeight,
      ownerId: first.id,
    });
    return true;
  }

  private advanceErased(erased: ErasedInRun, pending: PendingChange): void {
    const gap = stackGap(erased.letterHeight);
    const placedArea = this.areaOfChange(pending);
    const exceptIds = erased.exceptIds ?? erased.target.map(({ id }) => id);
    const next: ErasedInRun = {
      regionIds: erased.regionIds,
      target: [],
      exceptIds,
      takesBack: [],
      area: nextStackedArea(erased.area, placedArea, gap),
      letterHeight: erased.letterHeight,
      ownerId: erased.ownerId ?? pending.id,
    };
    this.erased = this.erased.map((other) => (other === erased ? next : other));
  }

  private findErased(write: WriteLike): ErasedInRun | undefined {
    const active = this.erased.filter((erased) =>
      erased.ownerId
        ? this.arePending([erased.ownerId])
        : erased.target.length === 0 || this.arePending(erased.takesBack),
    );
    const unclaimedCount = active.filter((erased) => !erased.ownerId).length;
    return active.find((erased) =>
      erased.ownerId
        ? this.matchesClaimed(write, erased)
        : this.takesPlaceOf(write, erased, unclaimedCount === 1),
    );
  }

  private findErasedForMove(
    move: Extract<CanvasProposal, { kind: 'move' }>,
  ): ErasedInRun | undefined {
    const active = this.erased.filter((erased) =>
      erased.ownerId
        ? this.arePending([erased.ownerId])
        : erased.target.length === 0 || this.arePending(erased.takesBack),
    );
    return active.find((erased) => {
      if (this.anchorMatchesErased(move.anchor, erased)) return true;
      if (!erased.area || !move.anchor.rect) return false;
      const { scene } = this.lookAround();
      const target = resolveAnchor(move.anchor, this.context, scene)?.rect;
      return Boolean(target && rectsIntersect(target, erased.area));
    });
  }

  private findWritten(erased: ErasedInRun): WriteLike[] {
    const pendingWrites = this.written.filter((write) => this.arePending([write.id]));
    if (pendingWrites.length === 0) return [];
    const isOnly = pendingWrites.length === 1;
    const direct = pendingWrites.filter((write) => this.takesPlaceOf(write, erased, isOnly));
    if (direct.length === pendingWrites.length) return direct;
    if (!erased.area) return direct;

    const { scene, pending } = this.lookAround();
    const reach = Math.max(ADJACENT_REACH, (erased.letterHeight ?? USUAL_LETTER) * 5);
    const matched = new Set<WriteLike>(direct);
    const cluster: Rect[] = [erased.area];
    for (const write of direct) {
      const area = pendingAreaOf(write.id, pending, scene);
      if (area) cluster.push(area);
    }

    let grew = true;
    while (grew) {
      grew = false;
      for (const write of pendingWrites) {
        if (matched.has(write)) continue;
        if (!this.isNearCluster(write, cluster, reach, scene, pending)) continue;
        matched.add(write);
        const area = pendingAreaOf(write.id, pending, scene);
        if (area) cluster.push(area);
        grew = true;
      }
    }

    if (matched.size === pendingWrites.length) {
      return pendingWrites.filter((write) => matched.has(write));
    }
    return direct;
  }

  private isNearCluster(
    write: WriteLike,
    cluster: readonly Rect[],
    reach: number,
    scene: SceneData,
    pending: readonly PendingProposal[],
  ): boolean {
    const isAnywhere = write.anchor.regionId === undefined && write.anchor.rect === undefined;
    if (isAnywhere) return true;
    const anchorRect = resolveAnchor(write.anchor, this.context, scene)?.rect ?? null;
    const writtenArea = pendingAreaOf(write.id, pending, scene);
    return cluster.some(
      (area) =>
        (anchorRect !== null && rectDistance(anchorRect, area) <= reach) ||
        (writtenArea !== null && rectDistance(writtenArea, area) <= reach),
    );
  }

  private anchorMatchesErased(anchor: Anchor, erased: ErasedInRun): boolean {
    if (anchor.regionId === undefined) return false;
    if (erased.regionIds.includes(anchor.regionId)) return true;
    const resolved = resolveRegionOrSection(anchor.regionId, this.context);
    if (!resolved) return false;
    const targetIds = erased.exceptIds ?? erased.target.map(({ id }) => id);
    return resolved.elementIds.some((id) => targetIds.includes(id));
  }

  private matchesClaimed(write: WriteLike, erased: ErasedInRun): boolean {
    const { anchor, placement } = write;
    const { exceptIds = [], area } = erased;
    if (this.anchorMatchesErased(anchor, erased)) return true;
    if (!area) return false;
    const { scene } = this.lookAround();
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

  private takesPlaceOf(write: WriteLike, erased: ErasedInRun, isOnly: boolean): boolean {
    const { anchor, placement } = write;
    const { target, area } = erased;
    if (this.anchorMatchesErased(anchor, erased)) return true;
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

  private areaOfChange(change: PendingChange): Rect | null {
    const scene = getCanvas(this.documentId)?.getScene() ?? this.lastSeen.scene;
    return proposalArea(change, scene);
  }

  private arePending(ids: readonly string[]): boolean {
    if (ids.length === 0) return false;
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

function pendingAreaOf(
  id: string,
  pending: readonly PendingProposal[],
  scene: SceneData,
): Rect | null {
  const found = pending.find((proposal) => proposal.id === id);
  return found ? proposalArea(found, scene) : null;
}

function stackGap(letterHeight?: number): number {
  const scaled = Math.round((letterHeight ?? USUAL_LETTER) * STACK_GAP_RATIO);
  return Math.min(MAX_STACK_GAP, Math.max(MIN_STACK_GAP, scaled));
}

function nextStackedArea(erasedArea: Rect | null, lastArea: Rect | null, gap: number): Rect | null {
  if (!erasedArea) return null;
  if (!lastArea) return erasedArea;
  const y = rectBottom(lastArea) + gap;
  return {
    x: erasedArea.x,
    y,
    width: erasedArea.width,
    height: Math.max(0, rectBottom(erasedArea) - y),
  };
}

function isOverlayProposal(proposal: CanvasProposal): boolean {
  return (
    proposal.kind === 'sketch' &&
    (proposal.placement === 'overlay' || proposal.sketch.coordinateSpace === 'image')
  );
}

function isWriteLike(proposal: CanvasProposal): proposal is WriteLike {
  return (
    proposal.kind === 'write' ||
    proposal.kind === 'graph' ||
    proposal.kind === 'plot' ||
    proposal.kind === 'sketch'
  );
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
