import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../../shared/auth/AuthProvider';
import { ApiError } from '../../../shared/http/client';
import { examApi } from '../api';
import { acknowledgeDraft, autosaveDeadline, updateDraft, type DraftAnswers } from '../attemptDrafts';
import { hasAnswer, type Answer, type Attempt, type SavedAnswer } from '../model';

const answerRows = (attempt: Attempt): Record<string, SavedAnswer> =>
  Object.fromEntries(attempt.answers.map(row => [row.questionId, row]));
const clockAnchor = (attempt: Attempt) => ({
  at: performance.now(), remaining: Date.parse(attempt.deadlineAt) - Date.parse(attempt.serverTime),
});

export function useAttemptSession({ initial, refresh }: { initial: Attempt; refresh: () => Promise<Attempt> }) {
  const { user } = useAuth();
  const cache = useQueryClient();
  const [attempt, setAttempt] = useState(initial);
  const [saved, setSaved] = useState(() => answerRows(initial));
  const [drafts, setDrafts] = useState<DraftAnswers>({});
  const [problem, setProblem] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const [recovering, setRecovering] = useState(false);
  const [unsavedAtDeadline, setUnsavedAtDeadline] = useState(0);
  const [anchor, setAnchor] = useState(() => clockAnchor(initial));
  const [elapsed, setElapsed] = useState(performance.now);
  const pending = useRef<DraftAnswers>({});
  const accepted = useRef(saved);
  const inFlight = useRef<Promise<boolean> | null>(null);
  const reloading = useRef(false);
  const finishRequested = useRef(false);
  const revision = useRef(0);
  const remaining = anchor.remaining - Math.max(0, elapsed - anchor.at);
  const hasTime = () => attempt.status === 'IN_PROGRESS'
    && anchor.remaining > Math.max(0, performance.now() - anchor.at);
  const editable = attempt.status === 'IN_PROGRESS' && remaining > 0 && !recovering;
  const dirtyCount = Object.keys(drafts).length;

  const replaceDrafts = (next: DraftAnswers) => {
    pending.current = next;
    setDrafts(next);
  };
  const replaceSaved = (next: Record<string, SavedAnswer>) => {
    accepted.current = next;
    setSaved(next);
  };
  const useServer = (value: Attempt) => {
    setAttempt(value);
    replaceSaved(answerRows(value));
    setAnchor(clockAnchor(value));
  };
  useEffect(() => {
    if (attempt.status !== 'IN_PROGRESS') return;
    const timer = window.setInterval(() => setElapsed(performance.now()), 250);
    return () => window.clearInterval(timer);
  }, [attempt.status]);
  useEffect(() => {
    if (!dirtyCount) return;
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, [dirtyCount]);

  const save = (): Promise<boolean> => {
    if (inFlight.current) return inFlight.current;
    const batch = Object.entries(pending.current);
    if (batch.length === 0) return Promise.resolve(true);
    if (reloading.current || !hasTime()) return Promise.resolve(false);
    setBusy(true);
    setProblem(undefined);
    const writer = async () => {
      try {
        for (const [id, draft] of batch) {
          if (!hasTime()) return false;
          const response = await examApi.saveAnswer(attempt.id, id, draft.answer, draft.version);
          replaceSaved({ ...accepted.current, [id]: response });
          replaceDrafts(acknowledgeDraft(pending.current, id, draft.revision, response.version));
        }
        return true;
      } catch (error) {
        setProblem(error);
        return false;
      }
    };
    inFlight.current = writer().finally(() => {
      inFlight.current = null;
      setBusy(false);
    });
    return inFlight.current;
  };

  const flush = async () => {
    while (Object.keys(pending.current).length > 0) {
      if (!(await save())) return false;
    }
    return true;
  };

  const submit = useMutation({ mutationFn: async (automatic: boolean) => {
    if (!automatic && (!(await flush()) || !hasTime())) throw new Error('未能在截止前保存作答，请检查保存状态');
    return automatic ? refresh() : examApi.submit(attempt.id);
  }, onSuccess: value => {
    useServer(value);
    if (value.status === 'SUBMITTED') {
      if (value.submitReason === 'TIMEOUT') setUnsavedAtDeadline(Object.keys(pending.current).length);
      replaceDrafts({});
      setProblem(undefined);
      cache.setQueryData(['exam-attempt', user?.id, value.id], value);
      void cache.invalidateQueries({ queryKey: ['exam-detail', user?.id, value.examId] });
      void cache.invalidateQueries({ queryKey: ['exams', user?.id] });
    } else finishRequested.current = false;
  } });

  const saveDeadline = dirtyCount ? autosaveDeadline(drafts) : null;
  const canAutosave = editable && !problem && !busy && !submit.isPending;
  useEffect(() => {
    if (!canAutosave || saveDeadline === null) return;
    const timer = window.setTimeout(() => void save(), Math.max(0, saveDeadline - performance.now()));
    return () => window.clearTimeout(timer);
  }, [canAutosave, saveDeadline]); // save reads the latest queued answers at dispatch.
  useEffect(() => {
    if (attempt.status === 'IN_PROGRESS' && remaining <= 0 && !busy && !submit.isPending && !finishRequested.current) {
      finishRequested.current = true;
      submit.mutate(true);
    }
  }, [attempt.status, remaining, busy, submit.isPending]);

  const answerFor = (id: string) => drafts[id] ? drafts[id].answer : saved[id]?.answer ?? null;
  const completed = attempt.questions.filter(row => hasAnswer(answerFor(row.id))).length;
  const lastSaved = Object.values(saved).reduce<string | null>((last, row) =>
    !last || Date.parse(row.savedAt) > Date.parse(last) ? row.savedAt : last, null);
  const edit = (id: string, value: Answer | null) => {
    if (!hasTime() || reloading.current || submit.isPending) return;
    replaceDrafts(updateDraft(pending.current, id, value, accepted.current[id]?.version ?? 0, ++revision.current, performance.now()));
  };
  const reset = async () => {
    if (inFlight.current || reloading.current) return;
    reloading.current = true;
    setBusy(true);
    setRecovering(true);
    try {
      const next = await refresh();
      useServer(next);
      replaceDrafts({});
      setProblem(undefined);
    } catch (error) {
      setProblem(error);
    } finally {
      reloading.current = false;
      setBusy(false);
      setRecovering(false);
    }
  };
  const conflict = problem instanceof ApiError && problem.status === 409;
  return { attempt, remaining, editable, busy, dirtyCount, completed, lastSaved, answerFor, edit,
    problem, conflict, save, flush, reset, submit, unsavedAtDeadline };
}
