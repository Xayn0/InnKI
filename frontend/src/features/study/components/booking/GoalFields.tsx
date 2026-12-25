import { Plus, X } from 'lucide-react';
import { useRef, type KeyboardEvent } from 'react';
import { Button, IconButton, Input } from '@/shared/ui';

const MAX_GOALS = 5;
export const MAX_GOAL_LENGTH = 200;

interface GoalFieldsProps {
  /** Always at least one field. Empty ones do not count. */
  goals: string[];
  onChange: (goals: string[]) => void;
}

/** What somebody wants to get done. Enter leads to the next one. */
export function GoalFields({ goals, onChange }: GoalFieldsProps) {
  const listRef = useRef<HTMLUListElement>(null);
  const canAdd = goals.length < MAX_GOALS;

  const focusField = (index: number) =>
    requestAnimationFrame(() => listRef.current?.querySelectorAll('input')[index]?.focus());
  const add = () => {
    onChange([...goals, '']);
    focusField(goals.length);
  };
  const handleKeyDown = (event: KeyboardEvent, index: number) => {
    if (event.key !== 'Enter') return;
    // Not yet the end of the form.
    event.preventDefault();
    if (index < goals.length - 1) focusField(index + 1);
    else if (canAdd && goals[index]?.trim()) add();
  };

  return (
    <div>
      <ul ref={listRef} className="space-y-1.5">
        {goals.map((goal, index) => (
          // The fields have no identity besides their place.
          <li key={index} className="flex items-center gap-1">
            <Input
              value={goal}
              maxLength={MAX_GOAL_LENGTH}
              aria-label={`Goal ${index + 1}`}
              placeholder={index === 0 ? 'Finish exercise sheet 3' : 'And what else?'}
              enterKeyHint="next"
              onChange={(event) =>
                onChange(goals.map((other, at) => (at === index ? event.target.value : other)))
              }
              onKeyDown={(event) => handleKeyDown(event, index)}
            />
            {goals.length > 1 && (
              <IconButton
                label={`Remove goal ${index + 1}`}
                onClick={() => onChange(goals.filter((_, at) => at !== index))}
              >
                <X />
              </IconButton>
            )}
          </li>
        ))}
      </ul>
      {canAdd && goals.at(-1)?.trim() && (
        <Button variant="ghost" size="sm" onClick={add} className="mt-1 -ml-2 text-fg-muted">
          <Plus />
          Add a goal
        </Button>
      )}
    </div>
  );
}
