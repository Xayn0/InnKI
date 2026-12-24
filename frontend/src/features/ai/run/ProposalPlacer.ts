/**
 * Puts the proposals of one run on the canvas, as ghosts or, with auto-accept, for good.
 *
 * Auto-accept covers new content only. Edits, replacements and erasures always wait for the user,
 * because they change what is already there, and a text in a PDF could talk the model into them.
 *
 * When a run erases a pending result (or accepted content in the same frame/spot) and writes a new
 * one, this coalesces both into one replacement so the user sees a single change to accept.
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
import { currentLetterOf } from '../proposals/moveProposal';
import { findOriginal, targetOf } from '../proposals/originals';
import { isDocument, type PendingProposal, type TargetElement } from '../proposals/PendingProposal';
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

interface ErasedInRun extends ReplaceHint {
  regionIds: readonly string[];
  counted: boolean;
}

export class ProposalPlacer {
  private readonly documentId: string;
  private readonly context: RunContext;
  private readonly input: InputWatch;
  /** What the canvas looked like last. It is still needed when its tab is closed mid-run. */
  private lastSeen: CanvasState;
  private readonly results: PlacedResult[] = [];
  /** Unconsumed erasures from this run that a following write may coalesce into a replacement. */
  private readonly erased: ErasedInRun[] = [];

  constructor(canvas: CanvasHandle, context: RunContext, input: InputWatch) {
    this.documentId = canvas.documentId;
    this.context = context;
    this.input = input;
    this.lastSeen = stateOf(canvas);
  }

  /** Resolves to null when the proposal no longer makes sense, or the run was stopped. */
  async place(proposal: CanvasProposal, signal: AbortSignal): Promise<ProposalEffect | null> {
    if (proposal.kind === 'erase') return this.placeErase(proposal, signal);

    const matched = isWriteLike(proposal) ? this.matchErased(proposal) : null;
    const result = await materializeProposal(
      proposal,
      this.context,
      this.lookAround,
      undefined,
      matched ?? undefined,
    );
    if (!result || signal.aborted) return null;
    if (matched) this.consumeErased(matched);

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
    // When coalesced with an erase already counted in this run, keep the count at 1.
    return matched?.counted ? null : 'canvas';
  }

  /**
   * Makes sure the user sees what the run has put on the canvas. Call it once, at the end of the run:
   * following each result would push the user's own work, and the earlier results, out of view.
   */
  showResults(): void {
    const canvas = getCanvas(this.documentId);
    if (canvas) showOnCanvas(canvas, this.results, this.input.isBusy());
  }

  private async placeErase(
    proposal: Extract<CanvasProposal, { kind: 'erase' }>,
    signal: AbortSignal,
  ): Promise<ProposalEffect | null> {
    const before = this.lookAround();
    const original = findOriginal(proposal.regionIds, this.context, before);
    const [onlyPending] = original.pending;
    const inheritedTarget: TargetElement[] =
      onlyPending && (onlyPending.kind === 'replace' || onlyPending.kind === 'move')
        ? onlyPending.target
        : targetOf(original.elements);
    const letterHeight =
      onlyPending && 'elements' in onlyPending
        ? currentLetterOf(
            onlyPending.elements,
            'letterHeight' in onlyPending ? onlyPending.letterHeight : undefined,
          )
        : currentLetterOf(original.elements);

    const result = await materializeProposal(proposal, this.context, this.lookAround);
    if (!result || signal.aborted) return null;
    const { proposal: pending, takesBack } = result;
    if (!pending) {
      takeBackPending(this.documentId, takesBack);
      this.erased.push({
        eraseProposalId: null,
        target: inheritedTarget,
        area: original.area,
        letterHeight,
        regionIds: proposal.regionIds,
        counted: true,
      });
      return 'canvas';
    }
    addPending(this.documentId, pending, takesBack);
    this.erased.push({
      eraseProposalId: pending.id,
      target: targetOf(original.elements),
      area: original.area,
      letterHeight,
      regionIds: proposal.regionIds,
      counted: true,
    });
    const canvas = getCanvas(this.documentId);
    if (canvas) {
      const area = proposalArea(pending, canvas.getScene());
      if (area) this.results.push({ area, anchor: null });
    }
    announceChange(this.documentId);
    return 'canvas';
  }

  /**
   * Finds an unconsumed erase from this run that `proposal` replaces. Pending take-backs coalesce
   * directly; accepted erasures coalesce only when spatially inside the same frame or targeting
   * the same region so unrelated erase + write calls stay independent.
   */
  private matchErased(proposal: WriteLike): ErasedInRun | null {
    if (this.erased.length === 0) return null;
    const { scene, pending } = this.lookAround();
    const pendingIds = new Set(pending.map(({ id }) => id));
    const anchorRegion = proposal.anchor.regionId;
    const targetContainer =
      proposal.placement === 'inside'
        ? resolveContainer(proposal.anchor, this.context, scene)?.rect
        : undefined;

    for (const candidate of this.erased) {
      if (candidate.eraseProposalId === null) {
        if (this.erased.length === 1) return candidate;
        if (anchorRegion && candidate.regionIds.includes(anchorRegion)) return candidate;
        if (targetContainer && candidate.area && rectsIntersect(targetContainer, candidate.area)) {
          return candidate;
        }
        continue;
      }
      // Accepted erase: still pending and spatially matched to the new write.
      if (!pendingIds.has(candidate.eraseProposalId)) continue;
      if (anchorRegion && candidate.regionIds.includes(anchorRegion)) return candidate;
      if (
        anchorRegion === undefined &&
        proposal.anchor.rect === undefined &&
        this.erased.length === 1
      ) {
        return candidate;
      }
      if (candidate.area && targetContainer) {
        const exceptIds = candidate.target.map((t) => t.id);
        const frame = insideArea(proposal.anchor, this.context, scene, exceptIds);
        if (
          rectsIntersect(targetContainer, candidate.area) ||
          (frame && rectsIntersect(frame, candidate.area))
        ) {
          return candidate;
        }
      }
      if (candidate.area) {
        const exceptIds = candidate.target.map((t) => t.id);
        const erasedFrame = enclosingInterior(candidate.area, exceptIds, scene);
        const neighbor = resolveNeighbor(proposal.anchor, this.context, scene)?.rect;
        if (erasedFrame && neighbor && rectsIntersect(erasedFrame, neighbor)) return candidate;
      }
    }
    return null;
  }

  private consumeErased(entry: ErasedInRun): void {
    const index = this.erased.indexOf(entry);
    if (index >= 0) this.erased.splice(index, 1);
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
