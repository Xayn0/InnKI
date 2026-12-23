/**
 * Wire protocol between the AI panel (this app) and the InnKI agent backend (FastAPI).
 * Mirrors backend/app/agent/protocol.py exactly. Change both files together.
 *
 * Flow:
 *   1. Client POSTs an AgentRunRequest to /api/agent/runs.
 *   2. Server streams Server-Sent Events: `event: <AgentEvent.type>` / `data: <AgentEvent JSON>`.
 *   3. Canvas edits arrive as `proposal` events. The client turns each into ghost elements that
 *      the user accepts or rejects. The server never mutates the document itself.
 *
 * Coordinate space: the server only ever sees SNAPSHOT PIXELS. (0,0) is the top-left of the image
 * that a region belongs to (`ContextRegion.image`). The client maps pixels back to world
 * coordinates using each snapshot's worldRect, which never leaves the client.
 *
 * JSON keys are camelCase on the wire.
 */
import type { AnnotationStyle, GraphSpec, PlotSpec } from '@/features/canvas/model/types';

/* ---------------------------------- Request ---------------------------------------------- */

/**
 * Sent with every request. The backend offers what older clients do not understand, such as
 * `replace` and `document` proposals, only from the version that introduced it.
 */
export const PROTOCOL_VERSION = 2;

/** The backend refuses a request beyond these. Texts are counted in characters. */
export const LIMITS = {
  instruction: 4_000,
  title: 200,
  regions: 500,
  regionText: 20_000,
  turnText: 20_000,
  moreSnapshots: 5,
} as const;

/** agent: may write on the canvas. ask: answers in the chat only, never edits. */
export type AgentMode = 'agent' | 'ask';

export interface PixelRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type ContextRegionKind = 'ink' | 'block' | 'text' | 'annotation' | 'pdf-page' | 'image';

/**
 * Something on the canvas the agent can refer to and anchor output to. Ink regions are
 * clusters of nearby strokes ("ink-1", "ink-2", ...). Other regions use the element id.
 */
export interface ContextRegion {
  id: string;
  kind: ContextRegionKind;
  /** The image that shows it: 0 for `snapshot`, n for `moreSnapshots[n - 1]`. */
  image: number;
  /** In pixels of that image. */
  rect: PixelRect;
  selected: boolean;
  /** Source text for blocks/text elements (Markdown/LaTeX). Absent for ink: read it from the image. */
  content?: string;
}

export interface SnapshotImage {
  imageBase64: string;
  mediaType: 'image/png' | 'image/jpeg' | 'image/webp';
  widthPx: number;
  heightPx: number;
}

export interface CanvasContext {
  documentTitle: string;
  /** What the main snapshot shows: the user's lasso selection, or the visible viewport. */
  focus: 'selection' | 'viewport';
  snapshot: SnapshotImage;
  /** Everything else in the document, in reading order, so the AI knows all the user wrote. */
  moreSnapshots: SnapshotImage[];
  /** False when the document is too large to show all of it. */
  isComplete: boolean;
  regions: ContextRegion[];
  /** Text of the PDF pages in view, when the document is an annotated PDF. */
  pdfText?: string;
}

export interface ChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

export interface AgentRunRequest {
  version: typeof PROTOCOL_VERSION;
  instruction: string;
  mode: AgentMode;
  /** A model id from GET /api/models, or "auto" for the best available. */
  model: string;
  /** Earlier turns of this document's thread, oldest first (text only). */
  history: ChatTurn[];
  canvas: CanvasContext;
}

/* ---------------------------------- Proposals -------------------------------------------- */

/** Which side of the anchor to place new content. "auto" lets the client choose free space. */
export type Placement = 'auto' | 'right' | 'below' | 'left' | 'above';

/** What new content relates to. regionId is preferred; rect is a fallback in snapshot pixels. */
export interface Anchor {
  regionId?: string;
  rect?: PixelRect;
}

export type WidthHint = 'narrow' | 'medium' | 'wide';

export type CanvasProposal =
  | {
      id: string;
      kind: 'write';
      /** Markdown with $inline$ / $$display$$ LaTeX, GFM tables and fenced code. */
      markdown: string;
      title?: string;
      anchor: Anchor;
      placement: Placement;
      width: WidthHint;
    }
  | {
      id: string;
      kind: 'graph';
      graph: GraphSpec;
      title?: string;
      anchor: Anchor;
      placement: Placement;
    }
  | {
      id: string;
      kind: 'plot';
      plot: PlotSpec;
      title?: string;
      anchor: Anchor;
      placement: Placement;
    }
  | { id: string; kind: 'annotate'; target: Anchor; style: AnnotationStyle; note?: string }
  | {
      id: string;
      kind: 'edit';
      blockId: string;
      markdown: string;
      /** The new title. The block keeps its old one when this is missing. */
      title?: string;
    }
  | { id: string; kind: 'erase'; regionIds: string[] }
  /** Puts a clean version in the place of what is there, handwriting included. One undo step. */
  | { id: string; kind: 'replace'; regionIds: string[]; markdown: string; title?: string }
  /** A new draft beside the current one, with its sections one below the other. */
  | { id: string; kind: 'document'; title: string; sections: DocumentSection[] };

export interface DocumentSection {
  title?: string;
  /** The same Markdown as in a `write` proposal. */
  markdown: string;
}

/* ---------------------------------- Events ----------------------------------------------- */

export interface ModelRef {
  id: string;
  label: string;
}

/** Why a run failed. The panel offers a different next step for some of them. */
export type RunErrorCode =
  | 'answer_too_long'
  | 'bad_key'
  | 'declined'
  | 'internal_error'
  | 'interrupted'
  | 'model_unavailable'
  | 'no_answer'
  | 'no_credit'
  | 'no_model'
  | 'rate_limited'
  | 'step_limit'
  | 'time_limit';

/** The activity row that says that the user's own key did not work has this id. */
export const OWN_KEY_ACTIVITY = 'own-key';

export type AgentEvent =
  | { type: 'run.started'; runId: string; model: ModelRef }
  /** Streamed chat text. In agent mode this is kept to a terse summary unless the user asked a question. */
  | { type: 'message.delta'; text: string }
  /** Progress row for the activity log, e.g. "Computing all subsets of {1,2,3,4}". Updated by id. */
  | {
      type: 'activity';
      id: string;
      status: 'running' | 'done' | 'error';
      label: string;
      detail?: string;
    }
  | { type: 'proposal'; proposal: CanvasProposal }
  | { type: 'run.completed'; usage?: { inputTokens: number; outputTokens: number } }
  | { type: 'run.failed'; error: { code: RunErrorCode; message: string } };

export type AgentEventType = AgentEvent['type'];

/* ---------------------------------- Models ----------------------------------------------- */

export interface ModelInfo {
  id: string;
  label: string;
  /** fast: quick lookups. balanced: default. deep: slow, strongest reasoning. */
  tier: 'fast' | 'balanced' | 'deep';
  /** False when it takes an AI account of the caller's own, which the caller does not have. */
  available: boolean;
}

export interface ModelsResponse {
  models: ModelInfo[];
}

/* ---------------------------------- User credentials ------------------------------------- */

/**
 * "Bring your own AI": users can connect their own OpenRouter account (OAuth PKCE) or paste an
 * Anthropic/OpenRouter key, so their usage is billed to them.
 *
 * Keys are NEVER written to browser storage (OpenRouter's rules forbid it):
 *   - Signed-in users: the key is sent once to PUT /api/credentials/{provider}; the backend stores
 *     it encrypted (server-side secret) and uses it automatically for that user's runs.
 *   - Guests: the key lives in memory for the tab only and is sent with each run in the headers
 *     below. The backend uses it for that request only and never stores or logs it.
 */
export type ProviderId = 'openrouter' | 'anthropic';

export interface CredentialInfo {
  provider: ProviderId;
  connected: boolean;
  /** ISO 8601, when connected. */
  updatedAt?: string;
}

/** PUT /api/credentials/{provider} body. */
export interface SaveCredentialRequest {
  apiKey: string;
}

/** GET /api/credentials response. */
export interface CredentialsResponse {
  credentials: CredentialInfo[];
}

export const USER_PROVIDER_HEADER = 'X-InnKI-Provider'; // ProviderId
export const USER_API_KEY_HEADER = 'X-InnKI-Api-Key';
