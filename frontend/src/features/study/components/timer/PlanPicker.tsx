/** Chooses how to study. The chosen plan also says what is known about it, and where that is from. */
import { ArrowUpRight, Check } from 'lucide-react';
import { useId } from 'react';
import type { StudyPlanId } from '@/services/persistence';
import { cn } from '@/shared/lib/cn';
import { getPlan, STUDY_PLANS } from '../../model/plans';

interface PlanPickerProps {
  value: StudyPlanId;
  onChange: (plan: StudyPlanId) => void;
}

export function PlanPicker({ value, onChange }: PlanPickerProps) {
  const name = useId();
  const { goodFor, evidence, sources } = getPlan(value);
  return (
    <div>
      <div role="radiogroup" aria-label="How to study" className="grid grid-cols-2 gap-1.5">
        {STUDY_PLANS.map((plan) => {
          const isChosen = plan.id === value;
          return (
            <label
              key={plan.id}
              className={cn(
                'pressable relative block rounded-md border px-2.5 py-2 has-focus-visible:outline-2 has-focus-visible:outline-accent',
                isChosen ? 'border-accent bg-accent-soft' : 'border-border hover:bg-surface-hover',
              )}
            >
              <input
                type="radio"
                name={name}
                value={plan.id}
                checked={isChosen}
                onChange={() => onChange(plan.id)}
                className="sr-only"
              />
              <span className="block font-medium">{plan.name}</span>
              <span className="block text-xs text-pretty text-fg-muted">{plan.rhythm}</span>
              {isChosen && (
                <Check aria-hidden className="absolute top-2 right-2 size-4 text-accent" />
              )}
            </label>
          );
        })}
      </div>
      <p className="mt-2.5 text-xs leading-relaxed text-pretty text-fg-muted">
        <span className="text-fg">{goodFor}</span> {evidence}{' '}
        {sources.map(({ label, url }) => (
          <a
            key={url}
            href={url}
            target="_blank"
            rel="noreferrer"
            className="mr-2 inline-flex items-center text-accent hover:underline pointer-coarse:py-1"
          >
            {label}
            <ArrowUpRight aria-hidden className="size-3" />
          </a>
        ))}
      </p>
    </div>
  );
}
