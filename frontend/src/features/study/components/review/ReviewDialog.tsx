/** Looks back on a session: one goal at a time, and then a line to take along. */
import { Check, X } from 'lucide-react';
import { useState } from 'react';
import type { StudyGoal, StudySession } from '@/services/persistence';
import { cn } from '@/shared/lib/cn';
import { Button, Dialog, DialogContent, DialogFooter, Textarea } from '@/shared/ui';
import { nextQuote } from '../../lib/nextQuote';
import type { Quote } from '../../model/quotes';
import { useStudyStore } from '../../state/studyStore';
import { openStudyDialog } from '../../state/studyDialogStore';
import { QuoteCard } from './QuoteCard';

const MAX_NOTE_LENGTH = 1000;

interface ReviewDialogProps {
  session: StudySession;
  onClose: () => void;
}

export function ReviewDialog({ session, onClose }: ReviewDialogProps) {
  const [goals, setGoals] = useState<StudyGoal[]>(session.goals);
  const [index, setIndex] = useState(0);
  const [result, setResult] = useState<{ isGood: boolean; quote: Quote } | null>(null);
  const goal = goals[index];

  const answer = (change: Partial<StudyGoal>) =>
    setGoals(goals.map((other, at) => (at === index ? { ...other, ...change } : other)));
  const goOn = () => {
    if (index < goals.length - 1) {
      setIndex(index + 1);
      return;
    }
    const reached = goals.filter(({ isReached }) => isReached).length;
    const isGood = reached >= goals.length / 2;
    setResult({ isGood, quote: nextQuote(isGood ? 'good' : 'bad') });
    void useStudyStore
      .getState()
      .update(session.id, { goals, reviewedAt: new Date().toISOString() });
  };

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent size="sm" title={result ? summarize(goals) : session.title}>
        {result ? (
          <>
            <QuoteCard quote={result.quote} />
            <DialogFooter>
              <Button
                onClick={() => openStudyDialog({ type: 'book', basis: session, isCopy: true })}
              >
                Book the next one
              </Button>
              <Button variant="primary" onClick={onClose}>
                Done
              </Button>
            </DialogFooter>
          </>
        ) : (
          goal && (
            // The key starts every goal with a fresh form.
            <GoalQuestion
              key={index}
              goal={goal}
              position={goals.length > 1 ? `Goal ${index + 1} of ${goals.length}` : 'Your goal'}
              isLast={index === goals.length - 1}
              onAnswer={answer}
              onNext={goOn}
              onBack={index > 0 ? () => setIndex(index - 1) : undefined}
            />
          )
        )}
      </DialogContent>
    </Dialog>
  );
}

interface GoalQuestionProps {
  goal: StudyGoal;
  position: string;
  isLast: boolean;
  onAnswer: (change: Partial<StudyGoal>) => void;
  onNext: () => void;
  onBack?: () => void;
}

function GoalQuestion({ goal, position, isLast, onAnswer, onNext, onBack }: GoalQuestionProps) {
  const { text, isReached, note } = goal;
  return (
    <div>
      <p className="text-xs text-fg-muted">{position}</p>
      <p className="mt-1 text-base font-medium text-pretty wrap-anywhere">{text}</p>

      <div role="radiogroup" aria-label="Did you do it?" className="mt-4 grid grid-cols-2 gap-2">
        <AnswerButton isChosen={isReached === true} onClick={() => onAnswer({ isReached: true })}>
          <Check />
          Did it
        </AnswerButton>
        <AnswerButton isChosen={isReached === false} onClick={() => onAnswer({ isReached: false })}>
          <X />
          Not this time
        </AnswerButton>
      </div>

      {isReached !== null && (
        <Textarea
          autoFocus
          value={note}
          maxLength={MAX_NOTE_LENGTH}
          maxRows={5}
          aria-label="Your note"
          placeholder={isReached ? 'What helped? (optional)' : 'What got in the way? (optional)'}
          onChange={(event) => onAnswer({ note: event.target.value })}
          className="mt-3 motion-safe:animate-fade-in"
        />
      )}
      <DialogFooter>
        {onBack && <Button onClick={onBack}>Back</Button>}
        <Button variant="primary" disabled={isReached === null} onClick={onNext}>
          {isLast ? 'Finish' : 'Next'}
        </Button>
      </DialogFooter>
    </div>
  );
}

interface AnswerButtonProps {
  isChosen: boolean;
  onClick: () => void;
  children: React.ReactNode;
}

function AnswerButton({ isChosen, onClick, children }: AnswerButtonProps) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={isChosen}
      onClick={onClick}
      className={cn(
        'pressable flex h-11 items-center justify-center gap-2 rounded-md border font-medium [&_svg]:size-4',
        isChosen
          ? 'border-accent bg-accent-soft text-accent'
          : 'border-border-strong hover:bg-surface-hover',
      )}
    >
      {children}
    </button>
  );
}

function summarize(goals: StudyGoal[]): string {
  const reached = goals.filter(({ isReached }) => isReached).length;
  if (goals.length === 1) return reached === 1 ? 'Goal reached' : 'Goal not reached';
  return `${reached} of ${goals.length} goals reached`;
}
