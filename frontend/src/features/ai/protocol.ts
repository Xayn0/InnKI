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
 * `replace`, `document`, `move` proposals and `inside` placement, only from the version that
 * introduced it.
 */
export const PROTOCOL_VERSION = 5;

/** The first version of the server that reads `CanvasContext.sections`. */
export const SECTIONS_VERSION = 4;

/** The first version of the server that reads `AgentRunRequest.notes` and `library`. */
export const NOTES_VERSION = 4;

/** The first version of the server that reads `ChatTurn.changes`. */
export const CHANGES_VERSION = 5;

/** The backend refuses a request beyond these. Texts are counted in characters. */
export const LIMITS = {
  instruction: 4_000,
  title: 200,
  regions: 500,
  regionText: 20_000,
  turnText: 20_000,
  changesPerTurn: 20,
  changeText: 400,
  pdfText: 60_000,
  moreSnapshots: 5,
  /** The characters and the pictures of one attached note. */
  noteText: 30_000,
  notePictures: 3,
  listedNotes: 100,
} as const;

/**
 * How results look on the paper: written by hand as real ink strokes, or typeset in a block. The
 * request carries the user's setting. The model can choose the other one when asked to.
 */
export type AnswerStyle = 'handwriting' | 'typed';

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
 * clusters of nearby strokes ("ink-1", "ink-2", ...) or drawn frames ("frame-1", ...). Other regions use
 * the element id.
 */
export interface ContextRegion {
  id: string;
  kind: ContextRegionKind;
  /** The image that shows it: 0 for `snapshot`, n for `moreSnapshots[n - 1]`. */
  image: number;
  /** In pixels of that image. */
  rect: PixelRect;
  selected: boolean;
  /**
   * A result of an earlier answer that the user has not accepted yet. The AI can take it back or
   * replace it, for example when it is asked to do it differently. That needs no confirmation.
   */
  pending?: boolean;
  /**
   * Source text for blocks/text elements (Markdown/LaTeX), and what frames and lines that divide the
   * page are. Absent for other ink: read it from the image.
   */
  content?: string;
}

/**
 * A part of the page that the user has set apart, with a line or with a wide gap around it. The AI can
 * name one instead of a region, to add something at its end.
 */
export interface ContextSection {
  id: string;
  /** The image that shows its regions. */
  image: number;
  /** What it holds, in pixels of that image. */
  rect: PixelRect;
  regionIds: string[];
  /** Blank paper in pixels up to the next section or line. Missing where the page goes on. */
  freeRight?: number;
  freeBelow?: number;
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
  /**
   * What the user chose to show: only the main snapshot (the default), or the whole document. A
   * selection always counts as `visible`.
   */
  scope: 'visible' | 'document';
  /** With scope `document`: everything outside the main snapshot, in reading order. */
  moreSnapshots: SnapshotImage[];
  /** False when the document holds more than what is shown. */
  isComplete: boolean;
  regions: ContextRegion[];
  /**
   * In reading order. Only for a server from protocol version 4 on, see `ModelsResponse`. Older ones
   * refuse a request with fields that they do not know.
   */
  sections?: ContextSection[];
  /** Text of the PDF pages in view, when the document is an annotated PDF. */
  pdfText?: string;
}

/** Another document of the user, to read only: it has no regions to refer to. */
export interface AttachedNote {
  title: string;
  kind: 'draft' | 'pdf';
  /** What is typed on it, and the words of its PDF pages. */
  text?: string;
  /** Its handwriting and its PDF pages. */
  snapshots: SnapshotImage[];
  /** False when the note holds more than what is sent. */
  isComplete: boolean;
}

/** A document of the user that the AI may ask for. Nothing but its name is sent. */
export interface ListedNote {
  /** Only valid for this request. */
  id: string;
  title: string;
  folder?: string;
}

export interface ChatTurn {
  role: 'user' | 'assistant';
  text: string;
  /**
   * What an answer did on the canvas. Only for a server from protocol version 5 on. Missing for
   * answers from before the page was loaded.
   */
  changes?: PastChange[];
}

/** What became of a change: it still waits for the user, or it went one of these ways. */
export type ChangeState = 'pending' | 'accepted' | 'rejected' | 'replaced';

/** A change of an earlier answer, so that the AI knows what it did and what became of it. */
export interface PastChange {
  /** In words, such as `wrote by hand, inside the drawn frame: "x = 3"`. */
  what: string;
  state: ChangeState;
}

export interface AgentRunRequest {
  version: typeof PROTOCOL_VERSION;
  instruction: string;
  mode: AgentMode;
  /**
   * "auto" for the best available, an id from GET /api/models, or a model of the user's own
   * account: `own:<provider>:<the provider's name for it>` (see ownModelId).
   */
  model: string;
  answerStyle: AnswerStyle;
  /** Earlier turns of this document's thread, oldest first. */
  history: ChatTurn[];
  canvas: CanvasContext;
  /**
   * Up to three notes that the user has added, and three that the AI has asked for. Like `library`, only
   * for a server from protocol version 4 on.
   */
  notes?: AttachedNote[];
  /** Only when the user lets the AI look into other notes by itself, latest first. */
  library?: ListedNote[];
}

/* ---------------------------------- Proposals -------------------------------------------- */

/** Which side of the anchor to place new content. "inside" puts it inside a drawn box or blank space. */
export type Placement = 'auto' | 'right' | 'below' | 'left' | 'above' | 'inside';

/** As a region: a section of its own, below everything else on the page. */
export const NEW_SECTION = 'new-section';

/** What new content relates to. regionId is preferred; rect is a fallback in snapshot pixels. */
export interface Anchor {
  /** A region, or for new content also a section or `NEW_SECTION`. */
  regionId?: string;
  rect?: PixelRect;
}

export type WidthHint = 'narrow' | 'medium' | 'wide';

/** Explicit size preference relative to what is there now (protocol version 4). */
export type SizeHint = 'fill' | 'larger' | 'smaller';

export type CanvasProposal =
  | {
      id: string;
      kind: 'write';
      style: AnswerStyle;
      /** Markdown with $inline$ / $$display$$ LaTeX, GFM tables and fenced code. */
      markdown: string;
      title?: string;
      anchor: Anchor;
      placement: Placement;
      width: WidthHint;
      size?: SizeHint;
    }
  | {
      id: string;
      kind: 'graph';
      style: AnswerStyle;
      graph: GraphSpec;
      title?: string;
      anchor: Anchor;
      placement: Placement;
      size?: SizeHint;
    }
  | {
      id: string;
      kind: 'plot';
      plot: PlotSpec;
      title?: string;
      anchor: Anchor;
      placement: Placement;
      size?: SizeHint;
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
  | {
      id: string;
      kind: 'replace';
      style: AnswerStyle;
      regionIds: string[];
      markdown: string;
      title?: string;
      size?: SizeHint;
    }
  /** A new draft beside the current one, with its sections one below the other. */
  | {
      id: string;
      kind: 'document';
      style: AnswerStyle;
      title: string;
      sections: DocumentSection[];
    }
  /** Moves or resizes existing or pending regions on the canvas. One undo step. */
  | {
      id: string;
      kind: 'move';
      regionIds: string[];
      anchor: Anchor;
      placement: Placement;
      size?: SizeHint;
    };

export interface DocumentSection {
  title?: string;
  /** The same Markdown as in a `write` proposal. */
  markdown: string;
}

/* ---------------------------------- Events ----------------------------------------------- */

export interface ModelRef {
  id: string;
  label: string;
  /** Provider label that served the run (e.g. "Google", "Cloudflare"). */
  service?: string;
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
  | 'plan_limit'
  | 'rate_limited'
  | 'step_limit'
  | 'time_limit';

/* Activity rows that the user has to see, also when the others are folded. */
/** The user's own key or model did not work. */
export const OWN_KEY_ACTIVITY = 'own-key';
/** The answer was written without the other notes. */
export const MISSING_NOTES_ACTIVITY = 'missing-notes';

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
  /**
   * The AI needs notes from the `library` first. Documents are in the browser, so this ends the run, and
   * the app asks the same question again with these notes.
   */
  | { type: 'notes.requested'; noteIds: string[] }
  | { type: 'run.completed'; usage?: { inputTokens: number; outputTokens: number } }
  | { type: 'run.failed'; error: { code: RunErrorCode; message: string } };

export type AgentEventType = AgentEvent['type'];

/* ---------------------------------- Models ----------------------------------------------- */

export interface ModelInfo {
  id: string;
  label: string;
  /** fast: quick lookups. balanced: default. deep: slow, strongest reasoning. */
  tier: 'fast' | 'balanced' | 'deep';
  /**
   * Whether it can answer now. If not, a free model needs a key of the server's, and any other one an AI
   * account of the caller's own. Both can be chosen.
   */
  available: boolean;
  /** Missing before protocol version 5. */
  isFree?: boolean;
  /** Who runs it, and how far its free allowance goes. Only for a single free model. */
  service?: string;
  allowance?: string;
}

export interface ModelsResponse {
  models: ModelInfo[];
  /** The newest version of this protocol that the server understands. Missing before 4. */
  protocolVersion?: number;
}

/* ---------------------------------- User credentials ------------------------------------- */

/**
 * "Bring your own AI": users can connect their own OpenRouter account (OAuth PKCE) or paste an API
 * key for any of the supported providers below (`custom` uses their HTTPS base URL), so their
 * usage is billed to them.
 *
 * Keys are NEVER written to browser storage (OpenRouter's rules forbid it):
 *   - Signed-in users: the key is sent once to PUT /api/credentials/{provider}; the backend stores
 *     it encrypted (server-side secret) and uses it automatically for that user's runs.
 *   - Guests: the key lives in memory for the tab only and is sent with each run in the headers
 *     below. The backend uses it for that request only and never stores or logs it.
 */
export type ProviderId =
  | 'openrouter'
  | 'anthropic'
  | 'openai'
  | 'google'
  | 'groq'
  | 'nvidia'
  | 'mistral'
  | 'deepseek'
  | 'xai'
  /** Any other service with an OpenAI-compatible API, at `baseUrl`. */
  | 'custom';

export function ownModelId(provider: ProviderId, model: string): string {
  return `own:${provider}:${model}`;
}

export interface CredentialInfo {
  provider: ProviderId;
  connected: boolean;
  /** Only for `custom`. */
  baseUrl?: string;
  /** ISO 8601, when connected. */
  updatedAt?: string;
}

/** PUT /api/credentials/{provider} body. */
export interface SaveCredentialRequest {
  apiKey: string;
  /** Required for `custom`: https only, up to and without `/chat/completions`. */
  baseUrl?: string;
}

/** GET /api/credentials response. */
export interface CredentialsResponse {
  credentials: CredentialInfo[];
}

export const USER_PROVIDER_HEADER = 'X-InnKI-Provider'; // ProviderId
export const USER_API_KEY_HEADER = 'X-InnKI-Api-Key';
export const USER_BASE_URL_HEADER = 'X-InnKI-Base-Url'; // only for `custom`

/** GET /api/own-models/{provider}: what the caller's own account offers. */
export interface OwnModelsResponse {
  models: Array<{ id: string; label: string }>;
}
