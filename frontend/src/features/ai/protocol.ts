import type {
  AnnotationStyle,
  Author,
  GraphSpec,
  PlotSpec,
  SketchSpec,
} from '@/features/canvas/model/types';

export type {
  SketchArcItem,
  SketchArrowItem,
  SketchCircleItem,
  SketchGridCell,
  SketchGridItem,
  SketchItem,
  SketchLineItem,
  SketchPolygonItem,
  SketchRectItem,
  SketchSpec,
  SketchTextItem,
} from '@/features/canvas/model/types';

export const PROTOCOL_VERSION = 7;

export const SECTIONS_VERSION = 4;

export const NOTES_VERSION = 4;

export const CHANGES_VERSION = 5;

export const GRID_EDGES_VERSION = 7;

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

  noteText: 30_000,
  notePictures: 3,
  listedNotes: 100,
} as const;

export type AnswerStyle = 'handwriting' | 'typed';

export type AgentMode = 'agent' | 'ask';

export interface PixelRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type ContextRegionKind =
  'ink' | 'ai' | 'frame' | 'divider' | 'block' | 'text' | 'image' | 'pdf-page' | 'annotation';

export interface GridInfo {
  rows: number;
  cols: number;
  colEdges?: number[];
  rowEdges?: number[];
}

export interface ContextRegion {
  id: string;
  kind: ContextRegionKind;

  image: number;

  rect: PixelRect;
  selected: boolean;

  pending?: boolean;

  content?: string;

  colors?: string[];

  author?: Author;

  grid?: GridInfo;
}

export interface ContextSection {
  id: string;

  image: number;

  rect: PixelRect;
  regionIds: string[];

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

  focus: 'selection' | 'viewport';
  snapshot: SnapshotImage;

  scope: 'visible' | 'document';

  moreSnapshots: SnapshotImage[];

  isComplete: boolean;
  regions: ContextRegion[];

  sections?: ContextSection[];

  pdfText?: string;
}

export interface AttachedNote {
  title: string;
  kind: 'draft' | 'pdf';

  text?: string;

  snapshots: SnapshotImage[];

  isComplete: boolean;
}

export interface ListedNote {
  id: string;
  title: string;
  folder?: string;
}

export interface ChatTurn {
  role: 'user' | 'assistant';
  text: string;

  changes?: PastChange[];
}

export type ChangeState = 'pending' | 'accepted' | 'rejected' | 'replaced';

export interface PastChange {
  what: string;
  state: ChangeState;
}

export interface AgentRunRequest {
  version: typeof PROTOCOL_VERSION;
  instruction: string;
  mode: AgentMode;

  model: string;
  answerStyle: AnswerStyle;

  history: ChatTurn[];
  canvas: CanvasContext;

  notes?: AttachedNote[];

  library?: ListedNote[];
}

export type Placement = 'auto' | 'below' | 'right' | 'left' | 'above' | 'inside' | 'overlay';

export const NEW_SECTION = 'new-section';

export interface Anchor {
  regionId?: string;
  rect?: PixelRect;
}

export type WidthHint = 'narrow' | 'medium' | 'wide';

export type SizeHint = 'fill' | 'larger' | 'smaller';

export type CanvasProposal =
  | {
      id: string;
      kind: 'write';
      style: AnswerStyle;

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
      style?: AnswerStyle;
      plot: PlotSpec;
      title?: string;
      anchor: Anchor;
      placement: Placement;
      size?: SizeHint;
    }
  | {
      id: string;
      kind: 'sketch';
      style: AnswerStyle;
      sketch: SketchSpec;
      title?: string;
      anchor: Anchor;
      placement: Placement;
      size?: SizeHint;
    }
  | {
      id: string;
      kind: 'annotate';
      target: Anchor;
      style: AnnotationStyle;
      note?: string;
      color?: string;
    }
  | {
      id: string;
      kind: 'edit';
      blockId: string;
      markdown: string;

      title?: string;
    }
  | { id: string; kind: 'erase'; regionIds: string[] }
  | {
      id: string;
      kind: 'replace';
      style: AnswerStyle;
      regionIds: string[];
      markdown: string;
      title?: string;
      size?: SizeHint;
    }
  | {
      id: string;
      kind: 'document';
      style: AnswerStyle;
      title: string;
      sections: DocumentSection[];
    }
  | {
      id: string;
      kind: 'move';
      regionIds: string[];
      anchor: Anchor;
      placement: Placement;
      size?: SizeHint;
      scale?: number;
    };

export interface DocumentSection {
  title?: string;

  markdown: string;
}

export interface ModelRef {
  id: string;
  label: string;

  service?: string;
}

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

export const OWN_KEY_ACTIVITY = 'own-key';

export const MISSING_NOTES_ACTIVITY = 'missing-notes';

export type AgentEvent =
  | { type: 'run.started'; runId: string; model: ModelRef }
  | { type: 'message.delta'; text: string }
  | {
      type: 'activity';
      id: string;
      status: 'running' | 'done' | 'error';
      label: string;
      detail?: string;
    }
  | { type: 'proposal'; proposal: CanvasProposal }
  | { type: 'notes.requested'; noteIds: string[] }
  | { type: 'run.completed'; usage?: { inputTokens: number; outputTokens: number } }
  | { type: 'run.failed'; error: { code: RunErrorCode; message: string } };

export type AgentEventType = AgentEvent['type'];

export interface ModelInfo {
  id: string;
  label: string;

  tier: 'fast' | 'balanced' | 'deep';

  available: boolean;

  isFree?: boolean;

  service?: string;
  allowance?: string;
  priceIn?: number;
  priceOut?: number;
}

export interface ModelsResponse {
  models: ModelInfo[];

  protocolVersion?: number;
}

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
  | 'custom';

export function ownModelId(provider: ProviderId, model: string): string {
  return `own:${provider}:${model}`;
}

export interface CredentialInfo {
  provider: ProviderId;
  connected: boolean;

  baseUrl?: string;

  updatedAt?: string;
}

export interface SaveCredentialRequest {
  apiKey: string;

  baseUrl?: string;
}

export interface CredentialsResponse {
  credentials: CredentialInfo[];
}

export const USER_PROVIDER_HEADER = 'X-InnKI-Provider';
export const USER_API_KEY_HEADER = 'X-InnKI-Api-Key';
export const USER_BASE_URL_HEADER = 'X-InnKI-Base-Url';

export interface OwnModelsResponse {
  models: Array<{ id: string; label: string }>;
}
