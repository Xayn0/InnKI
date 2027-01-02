import { getCanvas, type CanvasHandle, type ElementId, type SceneData } from '@/features/canvas';
import { proposalArea } from '../proposals/footprint';
import {
  changedElementIds,
  changesAnyOf,
  isDocument,
  type PendingDocument,
  type PendingProposal,
} from '../proposals/PendingProposal';
import { isObsolete, toAcceptCommand, toPreviewItems } from '../proposals/resolveProposal';
import { getSession, updateSession, type AssistantSession } from '../state/assistantStore';
import { createDocument, followCanvas } from './runBridge';

export function addPending(
  documentId: string,
  proposal: PendingProposal,
  takesBack: readonly string[] = [],
): void {
  const { pending } = getSession(documentId);

  const ids = changedElementIds(proposal);
  const others = pending.filter(
    (other) => !takesBack.includes(other.id) && !changesAnyOf(other, ids),
  );
  setPending(documentId, [...others, proposal], 'replaced');
}

export function takeBackPending(documentId: string, proposalIds: readonly string[]): void {
  const { pending } = getSession(documentId);
  setPending(
    documentId,
    pending.filter(({ id }) => !proposalIds.includes(id)),
    'replaced',
  );
}

function repositionedIdsOf(proposal: PendingProposal): ElementId[] {
  if (proposal.kind === 'move') return proposal.target.map(({ id }) => id);
  if (proposal.kind === 'edit') return [proposal.blockId];
  return [];
}

function referencedIdsOf(proposal: PendingProposal): ElementId[] {
  switch (proposal.kind) {
    case 'add':
      return proposal.target?.map(({ id }) => id) ?? [];
    case 'mark':
    case 'replace':
    case 'move':
      return proposal.target.map(({ id }) => id);
    case 'edit':
      return [proposal.blockId];
    case 'erase':
      return [...proposal.elementIds];
    case 'document':
      return [];
  }
}

function withPrerequisites(
  pending: readonly PendingProposal[],
  proposalId: string,
): PendingProposal[] {
  const targetIndex = pending.findIndex(({ id }) => id === proposalId);
  if (targetIndex === -1) return [];
  const target = pending[targetIndex]!;
  if (isDocument(target)) return [target];
  const included = new Set<number>([targetIndex]);
  const needed = new Set<ElementId>(referencedIdsOf(target));
  for (let i = targetIndex - 1; i >= 0; i -= 1) {
    const candidate = pending[i]!;
    if (isDocument(candidate)) continue;
    if (!repositionedIdsOf(candidate).some((id) => needed.has(id))) continue;
    included.add(i);
    for (const id of referencedIdsOf(candidate)) needed.add(id);
  }
  return pending.filter((_, index) => included.has(index));
}

export async function acceptPending(
  documentId: string,
  proposalId?: string,
  { isAutomatic = false } = {},
): Promise<void> {
  const { pending } = getSession(documentId);
  const accepted = proposalId === undefined ? pending : withPrerequisites(pending, proposalId);
  if (isAutomatic && proposalId !== undefined && accepted.length > 1) return;
  acceptChanges(
    documentId,
    accepted.filter((proposal) => !isDocument(proposal)),
  );

  for (const document of accepted.filter(isDocument)) {
    await acceptDocument(documentId, document, isAutomatic);
  }
}

const beforeDestructiveAcceptListeners = new Set<(documentId: string, scene: SceneData) => void>();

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

    if (isCreated) leaveOut(documentId, 'accepted', id);
  } finally {
    documentsInProgress.delete(id);
  }
}

export function undecidedDocument(documentId: string): PendingDocument | undefined {
  return getSession(documentId)
    .pending.filter(isDocument)
    .findLast(({ id }) => !documentsInProgress.has(id));
}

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

export function revealPending(documentId: string, proposalId: string): void {
  const canvas = getCanvas(documentId);
  const proposal = getSession(documentId).pending.find(({ id }) => id === proposalId);
  const area = canvas && proposal && proposalArea(proposal, canvas.getScene());
  if (area) canvas.revealRect(area);
}

type Decision = AssistantSession['decided'][string];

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

function showGhosts(documentId: string): void {
  const canvas = getCanvas(documentId);
  if (!canvas) return;
  const scene = canvas.getScene();
  const { pending } = getSession(documentId);
  const current = pending.filter((proposal) => !isObsolete(proposal, scene));
  if (current.length < pending.length) updateSession(documentId, { pending: current });
  canvas.setPreview(toPreviewItems(current, scene));
}

const updaters = new Map<string, () => void>();

function keepUpToDate(documentId: string): void {
  if (updaters.has(documentId)) return;
  let shownOn: CanvasHandle | undefined = getCanvas(documentId);
  let shownScene: SceneData | undefined = shownOn?.getScene();
  const stop = followCanvas(documentId, () => {
    const canvas = getCanvas(documentId);
    const scene = canvas?.getScene();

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
