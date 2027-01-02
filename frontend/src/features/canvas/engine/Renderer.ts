import type { SceneState, SceneStore } from '../state/sceneStore';
import type { ViewState, ViewStore } from '../state/viewStore';
import { changedArea } from './damage';
import { buildDisplayList, isOnPage, pdfPages, type DisplayItem } from './displayList';
import { InkLayer } from './InkLayer';
import { inkOnWhite, ThemeColors } from './palette';
import { isMarkItem } from './paintMarks';
import { paintPaper } from './paintPaper';
import { isRasterItem, paintRasters } from './paintRasters';
import { applyProjection, type Projection } from './projection';
import { getRasterProvider } from './rasterProviders';
import { outlinePath } from './strokePath';

export interface CanvasLayers {
  backdrop: HTMLCanvasElement;
  ink: HTMLCanvasElement;
  live: HTMLCanvasElement;
}

type Dirty = 'backdrop' | 'inkPosition' | 'inkContent' | 'live';

export class Renderer {
  private readonly layers: CanvasLayers;
  private readonly backdrop: CanvasRenderingContext2D;
  private readonly live: CanvasRenderingContext2D;
  private readonly ink: InkLayer;
  private readonly store: SceneStore;
  private readonly view: ViewStore;
  private readonly colors: ThemeColors;
  private readonly unsubscribers: Array<() => void>;
  private readonly dirty = new Set<Dirty>();
  private shownRasters: DisplayItem[] = [];

  private frame = 0;
  private pixelRatio = 1;

  constructor(layers: CanvasLayers, store: SceneStore, view: ViewStore) {
    this.layers = layers;
    this.backdrop = context2d(layers.backdrop, { alpha: false });

    this.live = context2d(layers.live);
    this.ink = new InkLayer(layers.ink, context2d(layers.ink), () => this.invalidate('inkContent'));
    this.store = store;
    this.view = view;
    this.colors = new ThemeColors(() => {
      this.ink.reset();
      this.invalidate('backdrop', 'inkContent', 'live');
    });
    this.unsubscribers = [
      store.subscribe((state, previous) => this.onSceneChange(state, previous)),
      view.subscribe((state, previous) => this.onViewChange(state, previous)),
      ...(['pdf-page', 'image'] as const).flatMap(
        (type) => getRasterProvider(type)?.subscribe(() => this.invalidate('backdrop')) ?? [],
      ),
    ];
    this.resize();
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.ink.dispose();
    this.colors.dispose();
    this.unsubscribers.forEach((unsubscribe) => unsubscribe());
  }

  private onSceneChange(state: SceneState, previous: SceneState): void {
    if (state.scene.paper !== previous.scene.paper) this.invalidate('backdrop');
    this.invalidate('inkContent');
  }

  private onViewChange(state: ViewState, previous: ViewState): void {
    if (state.viewport !== previous.viewport) {
      this.resize();
      return;
    }
    if (state.camera !== previous.camera) {
      this.invalidate('backdrop', 'inkPosition');

      if (state.interaction.kind !== 'idle') this.invalidate('live');
    }
    if (state.interaction !== previous.interaction) {
      this.invalidate('live');
      const kinds = [state.interaction.kind, previous.interaction.kind];

      if (kinds.includes('moving') || kinds.includes('erasing') || kinds.includes('resizing')) {
        this.invalidate('inkContent');
      }
    }
  }

  private invalidate(...parts: Dirty[]): void {
    parts.forEach((part) => this.dirty.add(part));
    if (this.frame !== 0) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.paint();
    });
  }

  private paint(): void {
    if (window.devicePixelRatio !== this.pixelRatio) this.resizeBitmaps();
    if (this.dirty.size === 1 && this.dirty.delete('live')) {
      this.paintLive();
      return;
    }
    const items = buildDisplayList(this.store.getState(), this.view.getState());

    const rasters = items.filter(isRasterItem);
    if (this.dirty.delete('backdrop') || changedArea(this.shownRasters, rasters)) {
      this.paintBackdrop();
      paintRasters(this.backdrop, this.projection(), rasters);
      this.shownRasters = rasters;
    }

    const contentChanged = this.dirty.delete('inkContent');
    if (this.dirty.delete('inkPosition') || contentChanged) {
      const frame = {
        items: items.filter(isMarkItem),
        projection: this.projection(),
        pixelRatio: this.pixelRatio,
        resolveColor: this.colors.resolve,
        haloColor: this.colors.token('--accent-soft'),
      };
      this.ink.paint(frame, contentChanged);
    }

    if (this.dirty.delete('live')) this.paintLive();
  }

  private resize(): void {
    this.resizeBitmaps();
    this.paint();
  }

  private resizeBitmaps(): void {
    const { viewport } = this.view.getState();
    this.pixelRatio = window.devicePixelRatio;
    for (const canvas of Object.values(this.layers)) {
      canvas.width = Math.round(viewport.width * this.pixelRatio);
      canvas.height = Math.round(viewport.height * this.pixelRatio);

      canvas.style.width = `${canvas.width / this.pixelRatio}px`;
      canvas.style.height = `${canvas.height / this.pixelRatio}px`;
    }
    this.ink.reset();
    this.dirty.add('backdrop').add('inkContent').add('live');
  }

  private paintBackdrop(): void {
    const { scene } = this.store.getState();

    const paper = pdfPages(scene).length > 0 ? '--surface-sidebar' : '--paper';
    const colors = {
      paper: this.colors.token(paper),
      pattern: this.colors.token('--paper-pattern'),
    };
    const size = this.layers.backdrop;
    paintPaper(this.backdrop, size, this.projection(), scene.paper, colors, this.pixelRatio);
  }

  private paintLive(): void {
    const context = this.live;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, this.layers.live.width, this.layers.live.height);
    applyProjection(context, this.projection());

    const { interaction, camera } = this.view.getState();
    if (interaction.kind === 'drawing') {
      const { points, style } = interaction;
      const [x = 0, y = 0] = points;
      const onPage = isOnPage(pdfPages(this.store.getState().scene), { x, y });
      context.fillStyle = (onPage ? inkOnWhite : this.colors.resolve)(style.color);
      context.fill(outlinePath(points, style));
    } else if (interaction.kind === 'erasing') {
      context.strokeStyle = this.colors.token('--fg-subtle');
      context.lineWidth = 1 / camera.zoom;
      context.beginPath();
      context.arc(interaction.at.x, interaction.at.y, interaction.radius, 0, 2 * Math.PI);
      context.stroke();
    }
  }

  private projection(): Projection {
    const { camera } = this.view.getState();
    const scale = camera.zoom * this.pixelRatio;
    return {
      originX: Math.round(camera.x * scale) / scale,
      originY: Math.round(camera.y * scale) / scale,
      scale,
    };
  }
}

function context2d(
  canvas: HTMLCanvasElement,
  settings?: CanvasRenderingContext2DSettings,
): CanvasRenderingContext2D {
  const context = canvas.getContext('2d', settings);
  if (!context) throw new Error('This browser does not support 2D canvas rendering.');
  return context;
}
