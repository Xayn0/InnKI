/**
 * Tells password managers which account a password belongs to, in forms that do not ask for the email.
 * It is a text field that nobody sees, because they ignore fields of the type "hidden".
 */
export function UsernameField({ email }: { email: string }) {
  return (
    <input
      type="text"
      name="email"
      autoComplete="username"
      value={email}
      readOnly
      aria-hidden
      tabIndex={-1}
      className="sr-only"
    />
  );
}
