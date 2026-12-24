import { nanoid } from 'nanoid';

/** What all imported elements have in common. The user made everything on the page. */
export function newElement() {
  return { id: nanoid(), author: 'user', createdAt: Date.now() } as const;
}
