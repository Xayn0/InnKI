import { getRepositories, type Repositories } from '@/services/persistence';

/**
 * Whether the user has not signed in or out since these were the active repositories. Ask after waiting
 * for something, or the work of one user ends up with the next one.
 */
export function isStillHere({ workspace }: Repositories): boolean {
  return getRepositories().workspace === workspace;
}
