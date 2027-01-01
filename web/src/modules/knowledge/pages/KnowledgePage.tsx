import { createElement, Fragment, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useAuth } from '../../../shared/auth/AuthProvider';
import { Failure, Loading } from '../../../shared/ui/Feedback';
import { AccessRecheck, KnowledgeContent } from '../components/KnowledgeContent';
import { KnowledgeEditor } from '../components/KnowledgeEditor';
import { openDraft, retainDraft, workspaceKey, type DraftChanges, type EditorDraft } from '../editorPolicy';
import type { SessionIdentity } from '../requests';
import { useKnowledgeAccess } from '../useKnowledgeAccess';
import './knowledge.css';

export default function KnowledgePage() {
  const { id } = useParams();
  const { user, error } = useAuth();
  if (!id || !user) return null;
  const scope = workspaceKey(user.id, user.role, id);
  return createElement(KnowledgeWorkspace, { key: scope, scope, courseId: id, user, authBlocked: !!error });
}

function KnowledgeWorkspace({ scope, courseId, user, authBlocked }: {
  scope: string; courseId: string; user: SessionIdentity; authBlocked: boolean;
}) {
  const isTeacher = user.role === 'TEACHER';
  const [draft, setDraft] = useState<EditorDraft>();
  const access = useKnowledgeAccess(user, courseId, authBlocked, result => {
    setDraft(current => retainDraft(scope, current, result));
  });

  // Unmount graph content and its dialogs (including their portals) while keeping the draft in memory.
  if (authBlocked) return null;

  const { view } = access;
  const back = createElement(Link, { to: `/courses/${encodeURIComponent(courseId)}`, className: 'back-link' }, '← 返回课程');
  if (view.mode === 'recheck') {
    return createElement(Fragment, null, back, createElement(AccessRecheck, { fetchStatus: view.fetchStatus, retry: access.reload }));
  }
  if (view.mode === 'failure') {
    return createElement(Fragment, null, back, createElement(Failure, { error: view.error, retry: access.reload }));
  }
  if (view.mode === 'loading') return createElement(Fragment, null, back, createElement(Loading));

  const editor = isTeacher ? retainDraft(scope, draft, view) : undefined;
  const updateDraft = (patch?: DraftChanges) => {
    setDraft(current => {
      if (!current || current.editor !== editor?.editor) return current;
      return patch ? { ...current, ...patch } : undefined;
    });
  };
  return createElement(Fragment, null, back,
    createElement(KnowledgeContent, {
      data: view.data, writable: isTeacher && view.data.courseStatus !== 'ARCHIVED', access,
      openEditor: target => setDraft(openDraft(scope, target)), editorOpen: !!editor,
    }),
    editor && createElement(KnowledgeEditor, {
      draft: editor, graph: view.data, refreshError: access.refreshError, refreshing: access.refreshing,
      canWrite: access.canWrite, write: access.write, reload: access.reload,
      close: () => updateDraft(), update: updateDraft,
    }));
}
