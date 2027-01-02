import type { User } from '../../shared/auth/AuthProvider';
import { ApiError } from '../../shared/http/client.ts';

export const knowledgeRoutePattern = '/courses/:id/knowledge-graph';

type Identity = Pick<User, 'id' | 'role' | 'mustChangePassword'>;

export function knowledgeAuthRecovery(isKnowledgeRoute: boolean, user: Identity | null, error: unknown) {
  if (!isKnowledgeRoute || !user || user.mustChangePassword || !['TEACHER', 'STUDENT'].includes(user.role)) return false;
  if (!error) return false;
  return !(error instanceof ApiError) || error.status >= 500 || error.status === 408 || error.status === 429;
}

export function confirmedKnowledgeSession(
  expected: Pick<Identity, 'id' | 'role'>,
  session?: { status: 'pending' | 'error' | 'success'; data?: Identity | null },
) {
  const user = session?.data;
  return session?.status === 'success' && user?.id === expected.id && user.role === expected.role && user.mustChangePassword === false;
}
