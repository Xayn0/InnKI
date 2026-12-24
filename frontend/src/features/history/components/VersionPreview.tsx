/** Renders a real visual preview of a stored canvas or annotated PDF version. */
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { renderPart } from '@/features/archive';
import { readScene, type SceneData } from '@/features/canvas';
import { IconButton, Spinner } from '@/shared/ui';
import { planPreview } from '../model/previewPlan';

const PREVIEW_MAX_SIDE_PX = 1200;

interface VersionPreviewProps {
  scene: SceneData;
  /** Accessible description of which version is shown, e.g. "Today at 14:20". */
  versionLabel: string;
}

type RenderResult =
  { key: string; status: 'ready'; src: string } | { key: string; status: 'failed' };

/** Mount with `key={version.id}` so switching versions resets the page index cleanly. */
export function VersionPreview({ scene, versionLabel }: VersionPreviewProps) {
  const safeScene = useMemo(() => readScene(scene), [scene]);
  const plan = useMemo(() => planPreview(safeScene), [safeScene]);
  const [pageIndex, setPageIndex] = useState(plan.initialPage);
  const [rendered, setRendered] = useState<RenderResult | null>(null);

  const activeIndex = Math.min(pageIndex, Math.max(0, plan.pages.length - 1));
  const currentPage = plan.pages[activeIndex];
  const renderKey = currentPage
    ? `${activeIndex}:${currentPage.region.x}:${currentPage.region.y}:${currentPage.region.width}:${currentPage.region.height}`
    : '';

  useEffect(() => {
    if (!currentPage) return;
    let cancelled = false;
    renderPart(safeScene, currentPage.region, PREVIEW_MAX_SIDE_PX).then(
      ({ mediaType, imageBase64 }) => {
        if (!cancelled) {
          setRendered({
            key: renderKey,
            status: 'ready',
            src: `data:${mediaType};base64,${imageBase64}`,
          });
        }
      },
      () => {
        if (!cancelled) setRendered({ key: renderKey, status: 'failed' });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [safeScene, currentPage, renderKey]);

  const activeResult = rendered?.key === renderKey ? rendered : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-4 py-2 text-xs text-fg-muted">
        <span className="truncate">{plan.summary}</span>
        {plan.pages.length > 1 && currentPage && (
          <div className="flex shrink-0 items-center gap-1">
            <IconButton
              label="Previous page"
              size="sm"
              disabled={activeIndex === 0}
              onClick={() => setPageIndex((index) => Math.max(0, index - 1))}
            >
              <ChevronLeft />
            </IconButton>
            <span className="min-w-20 text-center tabular-nums">{currentPage.label}</span>
            <IconButton
              label="Next page"
              size="sm"
              disabled={activeIndex >= plan.pages.length - 1}
              onClick={() => setPageIndex((index) => Math.min(plan.pages.length - 1, index + 1))}
            >
              <ChevronRight />
            </IconButton>
          </div>
        )}
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-surface p-3 sm:p-4">
        {!currentPage ? (
          <div className="flex h-48 w-64 items-center justify-center rounded-md border border-border bg-paper text-sm text-fg-muted">
            Empty page
          </div>
        ) : activeResult === null ? (
          <Spinner label="Rendering preview" />
        ) : activeResult.status === 'failed' ? (
          <p className="text-sm text-fg-muted">Preview could not be rendered.</p>
        ) : (
          <img
            src={activeResult.src}
            alt={`Preview of version from ${versionLabel}`}
            className="max-h-full max-w-full rounded-md border border-border object-contain shadow-sm"
          />
        )}
      </div>
    </div>
  );
}
