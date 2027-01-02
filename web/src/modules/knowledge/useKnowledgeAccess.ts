import { useId, useLayoutEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { User } from '../../shared/auth/AuthProvider';
import { canWriteGraph, graphView, nextGraphCheck, restartGraphCheck, type GraphAccess, type GraphCheck } from './editorPolicy';
import { knowledgeKey, readVerifiedGraph, type KnowledgeWrite, type SessionIdentity } from './requests';
import { confirmedKnowledgeSession } from './sessionRecovery';
import { KnowledgeWriteLock } from './writeLock';

export type RunKnowledgeWrite = (
  request: (write: KnowledgeWrite) => Promise<unknown>, committed?: () => void,
) => Promise<boolean>;

export function useKnowledgeAccess(
  user: SessionIdentity, courseId: string, authBlocked: boolean, onRead: (access: GraphAccess) => void,
) {
  const isTeacher = user.role === 'TEACHER';
  const cache = useQueryClient();
  const visit = useId();
  const [check, setCheck] = useState<GraphCheck>({ attempt: 0 });
  const [busy, setBusy] = useState(false);
  const [writes] = useState(() => new KnowledgeWriteLock());
  const current = useRef(check);
  const mounted = useRef(false);
  const wasAuthBlocked = useRef(false);
  const keyFor = (value: GraphCheck) => knowledgeKey(user.id, courseId, visit, value.attempt);

  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      writes.abort();
    };
  }, [writes]);

  // A global session failure invalidates all prior graph confirmations for this visit.
  useLayoutEffect(() => {
    if (authBlocked && !wasAuthBlocked.current) {
      const previous = current.current;
      const next = restartGraphCheck(previous);
      current.current = next;
      setCheck(next);
      void cache.cancelQueries({ queryKey: knowledgeKey(user.id, courseId, visit, previous.attempt), exact: true });
    }
    wasAuthBlocked.current = authBlocked;
  }, [authBlocked, cache, user.id, courseId, visit]);

  const graph = useQuery({
    // Each access check starts with an empty cache. Older reads cannot satisfy it.
    queryKey: keyFor(check),
    queryFn: async ({ signal }) => {
      const access = await readVerifiedGraph(courseId, user, signal);
      if (!signal.aborted && mounted.current && current.current === check) {
        if (access.mode === 'failure' || access.data.courseStatus === 'ARCHIVED') writes.abort();
        onRead(access);
      }
      return access;
    },
    enabled: !check.denial && !authBlocked,
    gcTime: 0,
    retry: false,
  });

  function writeFailed(error: Error) {
    const previous = current.current;
    const next = nextGraphCheck(previous, error);
    if (next === previous) return;
    current.current = next;
    setCheck(next);
    if (next.denial) onRead({ mode: 'failure', error: next.denial });
    void cache.cancelQueries({ queryKey: keyFor(previous), exact: true });
  }

  function hasConfirmedIdentity() {
    return confirmedKnowledgeSession(user, cache.getQueryState<User | null>(['me']));
  }

  function assertWritable() {
    const state = cache.getQueryState<GraphAccess>(keyFor(check));
    if (!mounted.current || !isTeacher || !hasConfirmedIdentity() || !canWriteGraph(check, current.current, state)) {
      throw new Error('课程当前不可编辑，请重新确认访问权限');
    }
  }

  async function refresh() {
    const target = current.current;
    if (!mounted.current || target.denial || !hasConfirmedIdentity()) return false;
    await cache.invalidateQueries({ queryKey: keyFor(target), exact: true });
    return mounted.current && current.current === target && hasConfirmedIdentity();
  }

  const write: RunKnowledgeWrite = (request, committed) => writes.run(async signal => {
    signal.throwIfAborted();
    assertWritable();
    try {
      await request({ user, signal, assertWritable });
    } catch (error) {
      if (mounted.current && !signal.aborted && error instanceof Error) writeFailed(error);
      throw error;
    }
    if (!mounted.current || signal.aborted) return false;
    // Clear a committed draft even if the graph refresh is interrupted by global auth recovery.
    committed?.();
    return await refresh() && !signal.aborted;
  }, value => { if (mounted.current) setBusy(value); });

  return {
    view: graphView(check, graph.data, graph.error, graph.fetchStatus),
    refreshError: graph.error,
    refreshing: graph.fetchStatus !== 'idle',
    canWrite: isTeacher && !authBlocked && !busy && canWriteGraph(check, current.current, graph),
    write,
    reload: () => { if (!authBlocked) void graph.refetch(); },
  };
}
