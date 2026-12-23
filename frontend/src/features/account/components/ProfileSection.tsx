import { useId, useState, type FormEvent } from 'react';
import { Button, Input, toast } from '@/shared/ui';
import { saveName, useProfile, type Profile } from '../state/profileStore';
import { Avatar } from './Avatar';

const MAX_NAME_LENGTH = 100;

/** Picture, name and address. Only the name can be changed here. */
export function ProfileSection({ email }: { email: string }) {
  const profile = useProfile();
  return (
    <div className="flex flex-wrap items-center gap-3 py-3">
      <Avatar
        name={profile?.name ?? email}
        url={profile?.avatarUrl ?? null}
        className="size-10 text-base"
      />
      <div className="min-w-0 flex-1 basis-40">
        {profile?.name && <p className="truncate font-medium">{profile.name}</p>}
        <p className={profile?.name ? 'truncate text-fg-muted' : 'truncate font-medium'}>{email}</p>
      </div>
      {profile && <NameForm key={profile.name} profile={profile} />}
    </div>
  );
}

/** Starts anew when another name was saved. */
function NameForm({ profile }: { profile: Profile }) {
  const id = useId();
  const [isEditing, setIsEditing] = useState(false);
  const [name, setName] = useState(profile.name ?? '');
  const [isSaving, setIsSaving] = useState(false);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setIsSaving(true);
    const isSaved = await saveName(profile, name);
    setIsSaving(false);
    if (isSaved) setIsEditing(false);
    else toast.error('Your name could not be saved', { description: 'Try again in a moment.' });
  };

  if (!isEditing) {
    return (
      <Button onClick={() => setIsEditing(true)}>
        {profile.name ? 'Change name' : 'Add name'}
      </Button>
    );
  }
  return (
    <form onSubmit={(event) => void save(event)} className="flex w-full flex-wrap items-end gap-2">
      <div className="min-w-0 flex-1 basis-40">
        <label htmlFor={id} className="mb-1 block text-xs font-medium">
          Name
        </label>
        <Input
          id={id}
          name="name"
          autoComplete="name"
          autoFocus
          maxLength={MAX_NAME_LENGTH}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </div>
      <Button variant="ghost" onClick={() => setIsEditing(false)}>
        Cancel
      </Button>
      <Button type="submit" variant="primary" loading={isSaving}>
        Save
      </Button>
    </form>
  );
}
