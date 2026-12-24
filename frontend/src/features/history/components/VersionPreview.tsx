/** A picture of a stored canvas, one page or part at a time. */
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import { renderPart } from '@/features/archive';
import { readScene, type Rect, type SceneData } from '@/features/canvas';
import { IconButton } from '@/shared/ui';
import { planPreview } from '../model/previewPlan';
import { useLoaded } from '../state/useLoaded';
import { Loaded } from './Loaded';

const MAX_SIDE_PX = 1200;

interface VersionPreviewProps {
  scene: SceneData;
  /** Says which version it is, for example "24 Dec 2026, 14:20". */
  versionLabel: string;
}

export function VersionPreview({ scene: storedScene, versionLabel }: VersionPreviewProps) {
  const scene = useMemo(() => readScene(storedScene), [storedScene]);
  const { pages, firstShown, summary } = useMemo(() => planPreview(scene), [scene]);
  const [index, setIndex] = useState(firstShown);
  const page = pages[index];

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-4 py-2 text-xs text-fg-muted">
        <span className="truncate">{summary}</span>
        {page && pages.length > 1 && (
          <div className="flex shrink-0 items-center gap-1">
            <IconButton
              label="Previous page"
              size="sm"
              disabled={index === 0}
              onClick={() => setIndex(index - 1)}
            >
              <ChevronLeft />
            </IconButton>
            <span className="min-w-20 text-center tabular-nums">{page.label}</span>
            <IconButton
              label="Next page"
              size="sm"
              disabled={index === pages.length - 1}
              onClick={() => setIndex(index + 1)}
            >
              <ChevronRight />
            </IconButton>
          </div>
        )}
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-surface p-3 sm:p-4">
        {page ? (
          <PagePicture
            scene={scene}
            region={page.region}
            description={`Preview of version from ${versionLabel}`}
          />
        ) : (
          <div className="flex h-48 w-64 items-center justify-center rounded-md border border-border bg-paper text-sm text-fg-muted">
            Empty page
          </div>
        )}
      </div>
    </div>
  );
}

interface PagePictureProps {
  scene: SceneData;
  region: Rect;
  description: string;
}

function PagePicture({ scene, region, description }: PagePictureProps) {
  const render = useCallback(() => renderPart(scene, region, MAX_SIDE_PX), [scene, region]);
  const { state, reload } = useLoaded(render);
  return (
    <Loaded
      state={state}
      loadingLabel="Rendering preview"
      failureTitle="The preview could not be drawn"
      onRetry={reload}
    >
      {({ mediaType, imageBase64 }) => (
        <img
          src={`data:${mediaType};base64,${imageBase64}`}
          alt={description}
          className="max-h-full max-w-full rounded-md border border-border object-contain shadow-sm"
        />
      )}
    </Loaded>
  );
}
