/**
 * The dashboard, which the app opens with: the notebooks, and on the other tab what was studied. The
 * explorer, the canvas and the assistant only appear once a notebook is open.
 */
import { StudyPage } from '@/features/study';
import { useLibraryStore } from '../../state/libraryStore';
import { usePlaceStore } from '../../state/placeStore';
import { HomeHeader } from './HomeHeader';
import { NotebooksPage } from './NotebooksPage';

export function Home() {
  const isReady = useLibraryStore((s) => s.status === 'ready');
  const homeView = usePlaceStore((s) => s.homeView);
  return (
    <div className="flex h-full flex-col">
      <HomeHeader />
      <main
        // Starts at the top on every tab.
        key={homeView}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
      >
        <div className="mx-auto min-h-full w-full max-w-4xl px-4 pt-8 pb-[calc(3rem+env(safe-area-inset-bottom))] sm:px-8 sm:pt-12">
          {isReady && (homeView === 'study' ? <StudyPage /> : <NotebooksPage />)}
        </div>
      </main>
    </div>
  );
}
