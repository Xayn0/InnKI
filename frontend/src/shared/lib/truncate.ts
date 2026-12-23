/**
 * Cuts `text` to at most `max` characters without cutting an emoji or a math letter in half. Half of
 * one is not valid Unicode, and the backend refuses a request that contains it.
 */
export function truncate(text: string, max: number): string {
  return text.slice(0, max).replace(/[\uD800-\uDBFF]$/, '');
}
