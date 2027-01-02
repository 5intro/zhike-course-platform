export { knowledgeAuthRecovery, knowledgeRoutePattern } from './sessionRecovery.ts';

export function knowledgePath(courseId: string) {
  return `/courses/${encodeURIComponent(courseId)}/knowledge-graph`;
}
