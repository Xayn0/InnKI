export function startsMention(before: string, after: string, caret: number): boolean {
  const isTyped = after.length === before.length + 1 && after[caret - 1] === '@';
  const previous = after[caret - 2] ?? ' ';
  return isTyped && /[\s(“"]/.test(previous);
}
