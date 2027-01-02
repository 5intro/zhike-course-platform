import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../../shared/auth/AuthProvider';
import { ApiError } from '../../../shared/http/client';
import { examApi } from '../api';
import { hasAnswer, type Answer, type Attempt, type SavedAnswer } from '../model';

interface Edit { answer: Answer | null; version: number; revision: number }
export function useAttemptSession({ initial, refresh }: { initial: Attempt; refresh: () => Promise<Attempt> }) {
  const { user } = useAuth();
  const cache = useQueryClient();
  const [attempt, setAttempt] = useState(initial);
  const [saved, setSaved] = useState<Record<string, SavedAnswer>>(() => Object.fromEntries(initial.answers.map(row => [row.questionId, row])));
  const [drafts, setDrafts] = useState<Record<string, Edit>>({});
  const [problem, setProblem] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const [anchor, setAnchor] = useState(() => ({ at: performance.now(), remaining: Date.parse(initial.deadlineAt) - Date.parse(initial.serverTime) }));
  const [elapsed, setElapsed] = useState(performance.now);
  const running = useRef(false);
  const finishRequested = useRef(false);
  const revision = useRef(0);
  const remaining = anchor.remaining - Math.max(0, elapsed - anchor.at);
  const editable = attempt.status === 'IN_PROGRESS' && remaining > 0 && !recovering;
  const dirtyCount = Object.keys(drafts).length;
  const useServer = (value: Attempt) => {
    setAttempt(value);
    setSaved(Object.fromEntries(value.answers.map(row => [row.questionId, row])));
    setAnchor({ at: performance.now(), remaining: Date.parse(value.deadlineAt) - Date.parse(value.serverTime) });
  };
  useEffect(() => {
    if (attempt.status !== 'IN_PROGRESS') return;
    const timer = window.setInterval(() => setElapsed(performance.now()), 250);
    return () => window.clearInterval(timer);
  }, [attempt.status]);
  useEffect(() => {
    if (!dirtyCount || !editable) return;
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, [dirtyCount, editable]);

  const save = async () => {
    if (running.current || !editable || !dirtyCount) return false;
    running.current = true; setBusy(true); setProblem(undefined);
    try {
      for (const [id, draft] of Object.entries(drafts)) {
        const response = await examApi.saveAnswer(attempt.id, id, draft.answer, draft.version);
        setSaved(prev => ({ ...prev, [id]: response }));
        setDrafts(prev => {
          const latest = prev[id];
          if (!latest) return prev;
          const next = { ...prev };
          if (latest.revision === draft.revision) delete next[id];
          else next[id] = { ...latest, version: response.version };
          return next;
        });
      }
      return true;
    } catch (error) { setProblem(error); return false; }
    finally { running.current = false; setBusy(false); }
  };

  useEffect(() => {
    if (!editable || !dirtyCount || problem || busy) return;
    const timer = window.setTimeout(() => void save(), 850);
    return () => window.clearTimeout(timer);
  }, [drafts, editable, problem, busy]); // Snapshot and request revision are tied to this draft batch.

  const submit = useMutation({ mutationFn: async (automatic: boolean) => {
    if (!automatic && (running.current || (dirtyCount > 0 && !(await save())))) throw new Error('请先完成答案保存');
    return automatic ? refresh() : examApi.submit(attempt.id);
  }, onSuccess: value => {
    useServer(value);
    if (value.status === 'SUBMITTED') {
      setDrafts({});
      setProblem(undefined);
      cache.setQueryData(['exam-attempt', user?.id, value.id], value);
      void cache.invalidateQueries({ queryKey: ['exam-detail', user?.id, value.examId] });
      void cache.invalidateQueries({ queryKey: ['exams', user?.id] });
    } else finishRequested.current = false;
  } });
  useEffect(() => {
    if (attempt.status === 'IN_PROGRESS' && remaining <= 0 && !busy && !finishRequested.current) {
      finishRequested.current = true;
      submit.mutate(true);
    }
  }, [attempt.status, remaining, busy]); // Request the authoritative state once at the local deadline.

  const answerFor = (id: string) => drafts[id] ? drafts[id].answer : saved[id]?.answer ?? null;
  const completed = attempt.questions.filter(row => hasAnswer(answerFor(row.id))).length;
  const lastSaved = Object.values(saved).reduce<string | null>((last, row) => !last || Date.parse(row.savedAt) > Date.parse(last) ? row.savedAt : last, null);
  const edit = (id: string, value: Answer | null) => {
    const nextRevision = ++revision.current;
    setDrafts(prev => ({ ...prev, [id]: {
      answer: value, version: prev[id]?.version ?? saved[id]?.version ?? 0, revision: nextRevision,
    } }));
  };
  const reset = async () => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setRecovering(true);
    try { const next = await refresh(); useServer(next); setDrafts({}); setProblem(undefined); }
    catch (error) { setProblem(error); }
    finally { running.current = false; setBusy(false); setRecovering(false); }
  };
  const conflict = problem instanceof ApiError && problem.status === 409;
  return { attempt, remaining, editable, busy, dirtyCount, completed, lastSaved, answerFor, edit,
    problem, conflict, save, reset, submit };
}
