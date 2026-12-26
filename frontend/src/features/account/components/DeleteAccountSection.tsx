import { type FormEvent, useId, useState } from 'react';
import { type AuthUser, SignInAgain, useAuth } from '@/features/auth';
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  Input,
  SettingsRow,
  toast,
} from '@/shared/ui';
import { AccountError, deleteAccount, REAUTHENTICATION_REQUIRED } from '../api/accountApi';

export function DeleteAccountSection({
  user,
  saveDocuments,
}: {
  user: AuthUser;
  saveDocuments: () => Promise<unknown>;
}) {
  const [isAsking, setIsAsking] = useState(false);
  return (
    <SettingsRow
      title="Delete account"
      description="Deletes your account and everything in it, for good."
    >
      <Button className="text-danger" onClick={() => setIsAsking(true)}>
        Delete account…
      </Button>
      {isAsking && (
        <DeleteAccountDialog
          user={user}
          saveDocuments={saveDocuments}
          onClose={() => setIsAsking(false)}
        />
      )}
    </SettingsRow>
  );
}

function DeleteAccountDialog({
  user,
  saveDocuments,
  onClose,
}: {
  user: AuthUser;
  saveDocuments: () => Promise<unknown>;
  onClose: () => void;
}) {
  const { signOut } = useAuth();
  const id = useId();
  const [typed, setTyped] = useState('');
  const [step, setStep] = useState<'confirm' | 'sign-in-again'>('confirm');
  const [isDeleting, setIsDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isConfirmed = typed.trim().toLowerCase() === user.email.toLowerCase();

  const remove = async () => {
    setIsDeleting(true);
    setError(null);
    try {
      await saveDocuments();
      await deleteAccount(typed.trim());
    } catch (failure) {
      setIsDeleting(false);
      if (failure instanceof AccountError && failure.code === REAUTHENTICATION_REQUIRED) {
        setStep('sign-in-again');
      } else {
        setStep('confirm');
        setError(failure instanceof AccountError ? failure.message : 'Something went wrong.');
      }
      return;
    }
    onClose();
    await signOut('here');
    toast.success('Your account is deleted');
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (isConfirmed) void remove();
  };

  if (step === 'sign-in-again') {
    return (
      <Dialog open onOpenChange={onClose}>
        <DialogContent
          size="sm"
          title="Sign in again"
          description="You signed in a while ago. Before your account is deleted, prove that it is you."
        >
          <SignInAgain
            user={user}
            beforeLeaving={saveDocuments}
            onConfirmed={() => {
              setStep('confirm');
              void remove();
            }}
          />
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent
        size="sm"
        title="Delete your account?"
        description="This deletes all documents, PDFs, pictures and conversations in your account, and the AI accounts you connected. Nobody can bring them back. If you want to keep something, download your data first."
      >
        <form onSubmit={submit}>
          <label htmlFor={id} className="mb-1.5 block">
            To confirm, type <b className="font-medium break-all">{user.email}</b>
          </label>
          <Input
            id={id}
            type="email"
            name="confirmation"
            autoComplete="off"
            spellCheck={false}
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
          />
          {error && (
            <p role="alert" className="mt-3 rounded-md bg-danger-soft px-3 py-2 text-danger">
              {error}
            </p>
          )}
          <DialogFooter>
            <DialogClose asChild>
              <Button>Cancel</Button>
            </DialogClose>
            <Button type="submit" variant="danger" loading={isDeleting} disabled={!isConfirmed}>
              Delete account
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
