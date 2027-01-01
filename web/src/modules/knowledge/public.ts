export function knowledgePath(courseId: string) {
  return `/courses/${encodeURIComponent(courseId)}/knowledge-graph`;
}
