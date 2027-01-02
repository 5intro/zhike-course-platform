export type ExamStatus = 'DRAFT' | 'PUBLISHED' | 'RESULTS_PUBLISHED';
export type StudentState = 'NOT_STARTED' | 'IN_PROGRESS' | 'SUBMITTED' | 'ABSENT';
export type QuestionType = 'SINGLE_CHOICE' | 'MULTIPLE_CHOICE' | 'TRUE_FALSE' | 'SHORT_ANSWER';
export interface Summary {
  id: string; courseId: string; title: string; status: ExamStatus;
  opensAt: string; endsAt: string; durationMinutes: number; version: number; showSolutions: boolean;
  studentState: StudentState | null; attemptId: string | null; serverTime: string;
}
export interface SelectedQuestion { questionId: string; points: number }
export interface ExamDetail { exam: Summary; classIds: string[]; questions: SelectedQuestion[] }
export interface ExamDraft {
  courseId: string; title: string; classIds: string[]; opensAt: string; endsAt: string;
  durationMinutes: number; showSolutions: boolean; version: number; questions: SelectedQuestion[];
}
export interface Answer { selectedOptionIds?: string[]; booleanValue?: boolean; text?: string }
export interface StudentQuestion {
  id: string; type: QuestionType; stem: string; points: number; options: { id: string; text: string }[];
}
export interface PaperQuestion extends StudentQuestion {
  questionId: string; versionId: string; answerKey?: Answer | null; explanation?: string | null;
}
export interface PublishExam {
  version: number;
  questionVersions: Pick<PaperQuestion, 'questionId' | 'versionId'>[];
}
export interface BankQuestion { id: string; type: QuestionType; stem: string }
export interface SavedAnswer {
  questionId: string; answer: Answer | null; version: number; savedAt: string;
}
export interface Attempt {
  id: string; examId: string; status: 'IN_PROGRESS' | 'SUBMITTED';
  startedAt: string; deadlineAt: string; serverTime: string; submittedAt: string | null;
  submitReason: 'MANUAL' | 'TIMEOUT' | null; questions: StudentQuestion[]; answers: SavedAnswer[];
}
export interface GradingSummary {
  id: string; studentId: string; studentName: string; studentNo: string;
  status: Attempt['status']; startedAt: string; submittedAt: string | null; totalScore: number | null;
}
export interface ScoredQuestion { question: PaperQuestion; answer: Answer | null; score: number | null }
export interface Grading { attempt: GradingSummary; questions: ScoredQuestion[] }
export interface Result { attendance: 'ABSENT' | 'SUBMITTED'; totalScore: number | null; questions: ScoredQuestion[] }
export interface Statistics {
  expected: number; participated: number; absent: number; inProgress: number; pending: number; graded: number;
  average: number | null; passRate: number | null; distribution: { label: string; count: number }[];
}

export const examStatuses: Record<ExamStatus, string> = {
  DRAFT: '草稿', PUBLISHED: '已发布', RESULTS_PUBLISHED: '成绩已发布',
};
export const studentStates: Record<StudentState, string> = {
  NOT_STARTED: '未作答', IN_PROGRESS: '作答中', SUBMITTED: '已交卷', ABSENT: '缺考',
};
export const questionTypes: Record<QuestionType, string> = {
  SINGLE_CHOICE: '单选题', MULTIPLE_CHOICE: '多选题', TRUE_FALSE: '判断题', SHORT_ANSWER: '简答题',
};

const dateFormat = new Intl.DateTimeFormat('zh-CN', {
  dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Shanghai',
});
export function displayDate(value: string | null) {
  return value ? dateFormat.format(new Date(value)) : '—';
}
export function answerText(answer: Answer | null | undefined, question: StudentQuestion) {
  if (answer?.booleanValue !== undefined) return answer.booleanValue ? '正确' : '错误';
  if (answer?.text) return answer.text;
  if (answer?.selectedOptionIds?.length) {
    return answer.selectedOptionIds.map(id => question.options.find(o => o.id === id)?.text ?? id).join('、');
  }
  return '未作答';
}

export const hasAnswer = (answer: Answer | null | undefined) =>
  !!(answer?.selectedOptionIds?.length || answer?.text?.trim() || typeof answer?.booleanValue === 'boolean');
