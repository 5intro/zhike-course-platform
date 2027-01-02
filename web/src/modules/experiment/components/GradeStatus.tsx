import { classifyGradeStatus, gradeStatusLabels, type GradeStatusFields } from '../gradeStatus';
import './grade-status.css';

export function GradeStatus(fields: GradeStatusFields) {
  return <span className="experiment-grade-status">{gradeStatusLabels[classifyGradeStatus(fields)]}</span>;
}
