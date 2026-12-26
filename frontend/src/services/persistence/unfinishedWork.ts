const running = new Map<string | object, Set<Promise<unknown>>>();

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

export function unfinishedWork(subject: string | object): Promise<unknown> | null {
  const tasks = running.get(subject);
  return tasks ? Promise.allSettled(tasks) : null;
}
