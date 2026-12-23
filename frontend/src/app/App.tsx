import { ImportOffer } from '@/features/auth';
import { hasOwnWork, Workspace } from '@/features/workspace';
import { Toaster, TooltipProvider } from '@/shared/ui';

export function App() {
  return (
    <TooltipProvider>
      <Workspace />
      <ImportOffer isWorthMoving={hasOwnWork} />
      <Toaster />
    </TooltipProvider>
  );
}
