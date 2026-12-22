import { ImportOffer } from '@/features/auth';
import { Workspace } from '@/features/workspace';
import { Toaster, TooltipProvider } from '@/shared/ui';

export function App() {
  return (
    <TooltipProvider>
      <Workspace />
      <ImportOffer />
      <Toaster />
    </TooltipProvider>
  );
}
