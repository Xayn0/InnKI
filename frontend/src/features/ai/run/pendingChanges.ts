/**
 * The changes waiting for the user's decision: shows them as ghosts, accepts and rejects them.
 *
 * The assistant store holds the proposals, the canvas draws them. This module keeps both in step,
 * also when the user edits the canvas or closes and reopens its tab in between (Observer).
 */
import { getCanvas, type CanvasHandle, type SceneData } from '@/features/canvas';
import { proposalArea } from '../proposals/footprint';
import {
  changedElementIds,
  changesAnyOf,
  isDocument,
  type PendingDocument,
  type PendingProposal,
} from '../proposals/PendingProposal';
import { isObsolete, toAcceptCommand, toPreviewItem } from '../proposals/resolveProposal';
import { getSession, updateSession, type AssistantSession } from '../state/assistantStore';
import { createDocument } from './documentCreator';
import { followCanvas } from './followCanvas';

/** Adds a proposal, in the place of the earlier ones that `takesBack` lists. */
export function addPending(
  documentId: string,
  proposal: PendingProposal,
  takesBack: readonly string[] = [],
): void {
  const { pending } = getSession(documentId);
  // A second new version of the same work takes the place of the first. Both would show it twice.
  const ids = changedElementIds(proposal);
  const others = pending.filter(
    (other) => !takesBack.includes(other.id) && !changesAnyOf(other, ids),
  );
  setPending(documentId, [...others, proposal], 'replaced');
}

/** Removes proposals that the AI itself takes back, for example to do them differently. */
export function takeBackPending(documentId: string, proposalIds: readonly string[]): void {
  const { pending } = getSession(documentId);
  setPending(
    documentId,
    pending.filter(({ id }) => !proposalIds.includes(id)),
    'replaced',
  );
}

/**
 * Accepts one proposal, or all of them. Whatever changes the canvas is a single undo step. Resolves
 * once the new documents among them are created, too.
 */
export async function acceptPending(
  documentId: string,
  proposalId?: string,
  { isAutomatic = false } = {},
): Promise<void> {
  const { pending } = getSession(documentId);
  const accepted = pending.filter(({ id }) => proposalId === undefined || id === proposalId);
  acceptChanges(
    documentId,
    accepted.filter((proposal) => !isDocument(proposal)),
  );
  // One after the other, so that each new title takes the earlier ones into account.
  for (const document of accepted.filter(isDocument)) {
    await acceptDocument(documentId, document, isAutomatic);
  }
}

const beforeDestructiveAcceptListeners = new Set<(documentId: string, scene: SceneData) => void>();

/**
 * Notified synchronously right before accepting a proposal that changes or removes existing user
 * work, so the workspace can save a `'before-ai'` version snapshot and offer one-click undo.
 */
export function onBeforeDestructiveAccept(
  listener: (documentId: string, scene: SceneData) => void,
): () => void {
  beforeDestructiveAcceptListeners.add(listener);
  return () => beforeDestructiveAcceptListeners.delete(listener);
}

function touchesUserWork(accepted: readonly PendingProposal[], scene: SceneData): boolean {
  for (const proposal of accepted) {
    if (proposal.kind === 'edit') {
      if (proposal.blockId in scene.elements) return true;
      continue;
    }
    if (proposal.kind === 'replace') {
      if (proposal.target.some(({ id }) => id in scene.elements)) return true;
      continue;
    }
    if (proposal.kind === 'erase') {
      if (proposal.elementIds.some((id) => id in scene.elements)) return true;
      continue;
    }
    if (proposal.kind === 'move') {
      if (
        proposal.elements.some(({ id }) => {
          const existing = scene.elements[id];
          return existing !== undefined && existing.author !== 'ai';
        })
      ) {
        return true;
      }
    }
  }
  return false;
}

function acceptChanges(documentId: string, accepted: readonly PendingProposal[]): void {
  const canvas = getCanvas(documentId);
  if (!canvas || accepted.length === 0) return;
  const { pending } = getSession(documentId);
  const beforeScene = canvas.getScene();
  const command = toAcceptCommand(accepted, beforeScene);

  // The ghosts go first, so that content never shows twice.
  setPending(
    documentId,
    pending.filter((proposal) => !accepted.includes(proposal)),
    'accepted',
  );
  if (command) {
    if (touchesUserWork(accepted, beforeScene)) {
      beforeDestructiveAcceptListeners.forEach((listener) => listener(documentId, beforeScene));
    }
    canvas.execute(command);
  }
}

/** The documents being created right now, because a second tap must not create another copy. */
const documentsInProgress = new Set<string>();

async function acceptDocument(
  documentId: string,
  { id, style, title, sections }: PendingDocument,
  isAutomatic: boolean,
): Promise<void> {
  if (documentsInProgress.has(id)) return;
  documentsInProgress.add(id);
  try {
    const isCreated = await createDocument({ style, title, sections }, { documentId, isAutomatic });
    // Otherwise it stays, so that the user can try again.
    if (isCreated) leaveOut(documentId, 'accepted', id);
  } finally {
    documentsInProgress.delete(id);
  }
}

/** The latest new document that nobody has decided about. With auto-accept, there is none. */
export function undecidedDocument(documentId: string): PendingDocument | undefined {
  return getSession(documentId)
    .pending.filter(isDocument)
    .findLast(({ id }) => !documentsInProgress.has(id));
}

/** Takes one proposal off the list, or all of them. */
export function rejectPending(documentId: string, proposalId?: string): void {
  leaveOut(documentId, 'rejected', proposalId);
}

function leaveOut(documentId: string, decision: Decision, proposalId?: string): void {
  const { pending } = getSession(documentId);
  setPending(
    documentId,
    pending.filter(({ id }) => proposalId !== undefined && id !== proposalId),
    decision,
  );
}

/** Switches between a clean version and the original it would replace, to compare them. */
export function toggleOriginal(documentId: string, proposalId: string): void {
  const { pending } = getSession(documentId);
  setPending(
    documentId,
    pending.map((proposal) =>
      proposal.id === proposalId && proposal.kind === 'replace'
        ? { ...proposal, showsOriginal: !proposal.showsOriginal }
        : proposal,
    ),
  );
}

/** Moves the view to a pending change. */
export function revealPending(documentId: string, proposalId: string): void {
  const canvas = getCanvas(documentId);
  const proposal = getSession(documentId).pending.find(({ id }) => id === proposalId);
  const area = canvas && proposal && proposalArea(proposal, canvas.getScene());
  if (area) canvas.revealRect(area);
}

type Decision = AssistantSession['decided'][string];

/** `decision` is what happened to the proposals that are no longer in the list. */
function setPending(
  documentId: string,
  pending: PendingProposal[],
  decision: Decision = 'replaced',
): void {
  const { pending: before, decided } = getSession(documentId);
  const gone = before.filter(({ id }) => !pending.some((proposal) => proposal.id === id));
  const decisions = Object.fromEntries(gone.map(({ id }) => [id, decision]));
  updateSession(documentId, { pending, decided: { ...decided, ...decisions } });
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
  const current = pending.filter((proposal) => !isObsolete(proposal, scene));
  if (current.length < pending.length) updateSession(documentId, { pending: current });
  canvas.setPreview(current.flatMap((proposal) => toPreviewItem(proposal, scene) ?? []));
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
