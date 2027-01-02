export { submitAssignment } from './requests.ts';

export const loadAssignmentList = () => import('./pages/AssignmentListPage');
export const loadAssignmentDetail = () => import('./pages/AssignmentDetailPage');
export const loadNewAssignment = () => import('./pages/NewAssignmentPage');
