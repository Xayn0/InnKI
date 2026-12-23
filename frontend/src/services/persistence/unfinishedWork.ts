/**
 * Work that will change a document once it is done, such as a picture that is being stored or an
 * answer that is being written. Whoever does it registers it here, so that the document's session
 * stays until then and saves the result (Registry pattern).
 *
 * The subject is the id of the document, or its scene store for code that does not know the id.
 */
const running = new Map<string | object, Set<Promise<unknown>>>();

/** Registers `work` until it settles, and returns it. */
export function trackWork<T>(subject: string | object, work: Promise<T>): Promise<T> {
  const tasks = running.get(subject) ?? new Set();
  running.set(subject, tasks.add(work));
  const end = () => {
    tasks.delete(work);
    if (tasks.size === 0) running.delete(subject);
  };
  work.then(end, end);
  return work;
}

/** Resolves once the work that is going on now has ended, in whichever way. Null if there is none. */
export function unfinishedWork(subject: string | object): Promise<unknown> | null {
  const tasks = running.get(subject);
  return tasks ? Promise.allSettled(tasks) : null;
}
