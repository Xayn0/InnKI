/**
 * Whether the user has just typed an @ at the start of a word, which names another note. An @ within a
 * word, as in an email address, is only a letter. `caret` is where the caret is after typing.
 */
export function startsMention(before: string, after: string, caret: number): boolean {
  const isTyped = after.length === before.length + 1 && after[caret - 1] === '@';
  const previous = after[caret - 2] ?? ' ';
  return isTyped && /[\s(“"]/.test(previous);
}
