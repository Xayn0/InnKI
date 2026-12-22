/**
 * The changes waiting for the user's decision: shows them as ghosts, accepts and rejects them.
 *
 * The assistant store holds the proposals, the canvas draws them. This module keeps both in step,
 * also when the user edits the canvas or closes and reopens its tab in between (Observer).
 */
import { getCanvas, type CanvasHandle, type SceneData } from '@/features/canvas';
import { proposalArea } from '../proposals/footprint';
import type { PendingProposal } from '../proposals/PendingProposal';
import { toAcceptCommand, toPreviewItem } from '../proposals/resolveProposal';
import { getSession, updateSession } from '../state/assistantStore';
import { followCanvas } from './followCanvas';

export function addPending(documentId: string, proposal: PendingProposal): void {
  const { pending } = getSession(documentId);
  // A second edit of the same block replaces the first, whose content it was based on.
  const others = pending.filter(
    (other) =>
      !(proposal.kind === 'edit' && other.kind === 'edit' && other.blockId === proposal.blockId),
  );
  setPending(documentId, [...others, proposal]);
}

/** Accepts one proposal, or all of them. This is a single undo step. */
export function acceptPending(documentId: string, proposalId?: string): void {
  const canvas = getCanvas(documentId);
  if (!canvas) return;
  const { pending } = getSession(documentId);
  const accepted = pending.filter(({ id }) => proposalId === undefined || id === proposalId);
  const command = toAcceptCommand(accepted, canvas.getScene());

  // The ghosts go first, so that content never shows twice.
  setPending(
    documentId,
    pending.filter((proposal) => !accepted.includes(proposal)),
  );
  if (command) canvas.execute(command);
}

/** Rejects one proposal, or all of them. */
export function rejectPending(documentId: string, proposalId?: string): void {
  const { pending } = getSession(documentId);
  setPending(
    documentId,
    pending.filter(({ id }) => proposalId !== undefined && id !== proposalId),
  );
}

/** Moves the view to a pending change. */
export function revealPending(documentId: string, proposalId: string): void {
  const canvas = getCanvas(documentId);
  const proposal = getSession(documentId).pending.find(({ id }) => id === proposalId);
  const area = canvas && proposal && proposalArea(proposal, canvas.getScene());
  if (area) canvas.revealRect(area);
}

function setPending(documentId: string, pending: PendingProposal[]): void {
  updateSession(documentId, { pending });
  showGhosts(documentId);
  if (pending.length > 0) keepUpToDate(documentId);
  else stopUpdating(documentId);
}

/** Draws the pending changes and drops those whose subject the user has removed. */
function showGhosts(documentId: string): void {
  const canvas = getCanvas(documentId);
  if (!canvas) return;
  const scene = canvas.getScene();
  const { pending } = getSession(documentId);
  const ghosts = pending.map((proposal) => toPreviewItem(proposal, scene));
  if (ghosts.includes(null)) {
    updateSession(documentId, { pending: pending.filter((_, index) => ghosts[index] !== null) });
  }
  canvas.setPreview(ghosts.filter((ghost) => ghost !== null));
}

const updaters = new Map<string, () => void>();

/** Redraws the ghosts when the scene changes or another view of the document takes over. */
function keepUpToDate(documentId: string): void {
  if (updaters.has(documentId)) return;
  let shownOn: CanvasHandle | undefined = getCanvas(documentId);
  let shownScene: SceneData | undefined = shownOn?.getScene();
  const stop = followCanvas(documentId, () => {
    const canvas = getCanvas(documentId);
    const scene = canvas?.getScene();
    // Panning also counts as a change of the canvas, and it happens on every frame.
    if (canvas === shownOn && scene === shownScene) return;
    shownOn = canvas;
    shownScene = scene;
    showGhosts(documentId);
  });
  updaters.set(documentId, stop);
}

function stopUpdating(documentId: string): void {
  updaters.get(documentId)?.();
  updaters.delete(documentId);
}
