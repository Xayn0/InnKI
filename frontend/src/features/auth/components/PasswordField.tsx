import { Eye, EyeOff } from 'lucide-react';
import { useState, type ComponentProps } from 'react';
import { IconButton } from '@/shared/ui';
import { AuthField } from './AuthField';

interface PasswordFieldProps extends Omit<ComponentProps<typeof AuthField>, 'type' | 'children'> {
  /** Tells password managers whether to fill in the password or to suggest one. */
  autoComplete: 'current-password' | 'new-password';
}

/** A password that can be shown, because it is easy to mistype on a tablet. */
export function PasswordField(props: PasswordFieldProps) {
  const [isShown, setIsShown] = useState(false);
  return (
    <AuthField
      {...props}
      type={isShown ? 'text' : 'password'}
      autoCapitalize="none"
      spellCheck={false}
      className="pr-9 pointer-coarse:pr-11"
    >
      <IconButton
        label={isShown ? 'Hide password' : 'Show password'}
        size="sm"
        onClick={() => setIsShown(!isShown)}
        className="absolute top-0.5 right-0.5 pointer-coarse:top-0 pointer-coarse:right-0"
      >
        {isShown ? <EyeOff /> : <Eye />}
      </IconButton>
    </AuthField>
  );
}
