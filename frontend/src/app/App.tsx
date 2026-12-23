import { ReadingQuestion } from '@/features/account';
import { AssistantNotice } from '@/features/ai';
import { AuthReturnDialog, ImportOffer } from '@/features/auth';
import { hasOwnWork, saveOpenDocuments, Workspace } from '@/features/workspace';
import { Toaster, TooltipProvider } from '@/shared/ui';

export function App() {
  return (
    <TooltipProvider>
      <Workspace />
      <AuthReturnDialog beforeLeaving={saveOpenDocuments} />
      <ImportOffer isWorthMoving={hasOwnWork} next={<ReadingQuestion />} />
      <AssistantNotice />
      <Toaster />
    </TooltipProvider>
  );
}
