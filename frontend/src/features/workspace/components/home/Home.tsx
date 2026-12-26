import { StudyDashboard } from '@/features/study';
import { useLibraryStore } from '../../state/libraryStore';
import { setHomeStatsExpanded } from '../../state/navigation';
import { usePlaceStore } from '../../state/placeStore';
import { HomeHeader } from './HomeHeader';
import { NotebooksPage } from './NotebooksPage';

export function Home() {
  const isReady = useLibraryStore((s) => s.status === 'ready');
  const homeView = usePlaceStore((s) => s.homeView);
  const statsScrollToken = usePlaceStore((s) => s.statsScrollToken);
  return (
    <div className="flex h-full flex-col">
      <HomeHeader />
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="mx-auto min-h-full w-full max-w-5xl space-y-8 px-4 pt-4 pb-[calc(3.5rem+env(safe-area-inset-bottom))] sm:px-8 sm:pt-8">
          {isReady && (
            <>
              <NotebooksPage />
              <StudyDashboard
                isStatsExpanded={homeView === 'study'}
                onToggleStats={setHomeStatsExpanded}
                scrollTrigger={statsScrollToken}
              />
            </>
          )}
        </div>
      </main>
    </div>
  );
}
