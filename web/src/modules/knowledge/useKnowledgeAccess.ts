import { useId, useLayoutEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { canWriteGraph, graphView, nextGraphCheck, type GraphAccess, type GraphCheck } from './editorPolicy';
import { knowledgeKey, readVerifiedGraph, type KnowledgeWrite, type SessionIdentity } from './requests';

export function useKnowledgeAccess(user: SessionIdentity, courseId: string, onRead: (access: GraphAccess) => void) {
  const isTeacher = user.role === 'TEACHER';
  const cache = useQueryClient();
  const visit = useId();
  const [check, setCheck] = useState<GraphCheck>({ attempt: 0 });
  const current = useRef(check);
  const mounted = useRef(false);
  const writes = useRef<AbortController | undefined>(undefined);
  useLayoutEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      writes.current?.abort();
      writes.current = undefined;
    };
  }, []);

  function cancelWrites() {
    writes.current?.abort();
    writes.current = undefined;
  }

  const keyFor = (value: GraphCheck) => knowledgeKey(user.id, courseId, visit, value.attempt);
  const graph = useQuery({
    // Each access check starts with an empty cache. Older reads cannot satisfy it.
    queryKey: keyFor(check),
    queryFn: async ({ signal }) => {
      const access = await readVerifiedGraph(courseId, user, signal);
      if (!signal.aborted && mounted.current && current.current === check) {
        if (access.mode === 'failure' || access.data.courseStatus === 'ARCHIVED') cancelWrites();
        onRead(access);
      }
      return access;
    },
    enabled: !check.denial,
    gcTime: 0,
    retry: false,
  });

  function writeFailed(error: Error) {
    if (!mounted.current || current.current !== check) return;
    const previous = current.current;
    const next = nextGraphCheck(previous, error);
    if (next === previous) return;
    current.current = next;
    setCheck(next);
    cancelWrites();
    if (next.denial) onRead({ mode: 'failure', error: next.denial });
    void cache.cancelQueries({ queryKey: keyFor(previous), exact: true });
  }

  function assertWritable() {
    const state = cache.getQueryState<GraphAccess>(keyFor(check));
    if (!mounted.current || !isTeacher || !canWriteGraph(check, current.current, state)) {
      throw new Error('课程当前不可编辑，请重新确认访问权限');
    }
  }

  function beginWrite(): KnowledgeWrite {
    assertWritable();
    writes.current ??= new AbortController();
    return { user, signal: writes.current.signal, assertWritable };
  }

  async function refresh() {
    if (!mounted.current || current.current !== check) return false;
    await cache.invalidateQueries({ queryKey: keyFor(check), exact: true });
    return mounted.current && current.current === check;
  }

  return {
    view: graphView(check, graph.data, graph.error, graph.fetchStatus),
    refreshError: graph.error,
    refreshing: graph.fetchStatus !== 'idle',
    writeFailed,
    canWrite: isTeacher && canWriteGraph(check, check, graph),
    beginWrite,
    reload: () => { void graph.refetch(); },
    refresh,
  };
}
