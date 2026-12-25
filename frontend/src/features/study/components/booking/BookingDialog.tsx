/** Books a study session, or changes one that has not begun yet. */
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import type { StudySession } from '@/services/persistence';
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  Input,
  Select,
} from '@/shared/ui';
import { useNow } from '../../hooks/useNow';
import {
  checkForm,
  createForm,
  LENGTHS,
  NEW_NOTEBOOK,
  type BookingForm,
} from '../../model/booking';
import { dayKey, formatDay, formatMinutes, formatTime, fromInputs } from '../../model/days';
import { bookSession } from '../../state/bookSession';
import { useNotebookStore } from '../../state/notebookStore';
import type { StudyDialog } from '../../state/studyDialogStore';
import { useStudyStore } from '../../state/studyStore';
import { PlanPicker } from '../timer/PlanPicker';
import { GoalFields } from './GoalFields';

const MAX_TITLE_LENGTH = 100;

interface BookingDialogProps {
  request: Extract<StudyDialog, { type: 'book' }>;
  onClose: () => void;
}

export function BookingDialog({ request, onClose }: BookingDialogProps) {
  const { day, basis, isCopy } = request;
  const edited: StudySession | undefined = isCopy ? undefined : basis;
  const notebooks = useNotebookStore((s) => s.notebooks);
  const [form, setForm] = useState<BookingForm>(() => {
    const isKnown = (id: string | null | undefined) => notebooks.some((other) => other.id === id);
    const session = basis && {
      ...basis,
      notebookId: isKnown(basis.notebookId) ? basis.notebookId : null,
    };
    const notebookId = isKnown(request.notebookId) ? request.notebookId : undefined;
    return createForm({ day, notebookId, session, isCopy }, new Date());
  });
  const [problem, setProblem] = useState<{ field: string; message: string } | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const now = useNow();

  const change = (update: Partial<BookingForm>) => {
    setForm((current) => ({ ...current, ...update }));
    setProblem(null);
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const check = checkForm(form, useStudyStore.getState().sessions, new Date(), edited?.id);
    if (!check.isValid) {
      setProblem(check);
      return;
    }
    setIsBusy(true);
    const isDone = await bookSession(form, check.startsAt, edited);
    setIsBusy(false);
    if (isDone) onClose();
  };

  const isNewNotebook = form.notebookId === NEW_NOTEBOOK;
  const errorId = useId();
  const invalid = (field: string) =>
    problem?.field === field ? { 'aria-invalid': true, 'aria-describedby': errorId } : {};
  const error = (field: string) =>
    problem?.field === field && (
      <p id={errorId} role="alert" className="mt-1.5 text-xs text-danger">
        {problem.message}
      </p>
    );

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent title={edited ? 'Change your session' : 'Book a study session'}>
        <form onSubmit={(event) => void submit(event)} noValidate className="space-y-4">
          <div>
            <Field label="What do you want to study?">
              <Input
                autoFocus
                value={form.title}
                maxLength={MAX_TITLE_LENGTH}
                placeholder={isNewNotebook ? 'Linear algebra' : 'Eigenvalues (optional)'}
                onChange={(event) => change({ title: event.target.value })}
                {...invalid('title')}
              />
            </Field>
            {error('title')}
          </div>

          <Field label="Notebook">
            <Select
              value={form.notebookId}
              onChange={(event) => change({ notebookId: event.target.value })}
            >
              <option value={NEW_NOTEBOOK}>New notebook</option>
              {notebooks.map(({ id, name }) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </Select>
          </Field>

          <div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <Field label="Day" className="col-span-2 sm:col-span-1">
                <Input
                  type="date"
                  value={form.day}
                  min={dayKey(now)}
                  onChange={(event) => change({ day: event.target.value })}
                  {...invalid('time')}
                />
              </Field>
              <Field label="Start">
                <Input
                  type="time"
                  value={form.time}
                  step={300}
                  onChange={(event) => change({ time: event.target.value })}
                  {...invalid('time')}
                />
              </Field>
              <Field label="How long">
                <Select
                  value={form.minutes}
                  onChange={(event) => change({ minutes: Number(event.target.value) })}
                >
                  {lengthsWith(form.minutes).map((minutes) => (
                    <option key={minutes} value={minutes}>
                      {formatMinutes(minutes)}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            {error('time')}
          </div>

          <Group label="How">
            <PlanPicker value={form.plan} onChange={(plan) => change({ plan })} />
          </Group>

          <Group label="What would make it a success? (optional)">
            <GoalFields goals={form.goals} onChange={(goals) => change({ goals })} />
          </Group>

          <DialogFooter>
            <p className="mr-auto self-center text-fg-muted">{describeTime(form, now)}</p>
            <DialogClose asChild>
              <Button>Cancel</Button>
            </DialogClose>
            <Button type="submit" variant="primary" loading={isBusy}>
              {edited ? 'Save' : 'Book it'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function Field(props: { label: string; className?: string; children: ReactNode }) {
  return (
    <label className={props.className ?? 'block'}>
      <span className="mb-1.5 block font-medium">{props.label}</span>
      {props.children}
    </label>
  );
}

/** For several controls, where a label would belong to the first one only. */
function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <fieldset>
      <legend className="mb-1.5 font-medium">{label}</legend>
      {children}
    </fieldset>
  );
}

function lengthsWith(minutes: number): number[] {
  return [...new Set([...LENGTHS, minutes])].sort((a, b) => a - b);
}

function describeTime({ day, time, minutes }: BookingForm, now: Date): string {
  const start = fromInputs(day, time);
  if (!start) return '';
  const end = new Date(start.getTime() + minutes * 60 * 1000);
  return `${formatDay(start, now)}, ${formatTime(start)} to ${formatTime(end)}`;
}
