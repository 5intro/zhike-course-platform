export type TypeCode = 'SINGLE_CHOICE' | 'MULTI_CHOICE' | 'TRUE_FALSE' | 'SHORT_ANSWER';
export type Difficulty = 'EASY' | 'MEDIUM' | 'HARD';
export type QuestionStatus = 'DRAFT' | 'AVAILABLE' | 'DISABLED';
export type PublishedQuestionStatus = Exclude<QuestionStatus, 'DRAFT'>;
export const difficulties = { EASY: '简单', MEDIUM: '中等', HARD: '困难' };
export const questionStatuses = {
  DRAFT: { label: '草稿', color: 'default' },
  AVAILABLE: { label: '可用', color: 'green' },
  DISABLED: { label: '已停用', color: 'default' },
} satisfies Record<QuestionStatus, { label: string; color: string }>;

export function questionStatusAction(status: QuestionStatus): { label: string; target: PublishedQuestionStatus } {
  return status === 'AVAILABLE'
    ? { label: '停用', target: 'DISABLED' }
    : { label: '启用', target: 'AVAILABLE' };
}

export interface TypeName { typeCode: TypeCode; displayName: string }
export interface Catalog { courseTitle: string; readOnly: boolean; types: TypeName[] }
export interface Summary {
  id: string;
  typeCode: TypeCode;
  difficulty: Difficulty;
  stem: string;
  version: number;
  status: QuestionStatus;
}
export interface Option { id: string; text: string }
export type Answer = string[] | boolean | string;
export interface QuestionVersion extends Omit<Summary, 'status'> {
  explanation: string;
  content: { options?: Option[]; answer: Answer };
}
export interface Detail extends QuestionVersion { status: QuestionStatus }
export interface HistoricalVersion extends QuestionVersion { createdAt: string }
export interface RevisionSummary { version: number; difficulty: Difficulty; createdAt: string }
export interface Draft {
  typeCode: TypeCode;
  difficulty: Difficulty;
  stem: string;
  options?: Option[];
  answer: Answer;
  explanation?: string;
}
export interface Filters {
  page: number;
  q: string;
  typeCode?: TypeCode;
  difficulty?: Difficulty;
  status?: QuestionStatus;
}

export function isChoice(type: TypeCode) {
  return type === 'SINGLE_CHOICE' || type === 'MULTI_CHOICE';
}

export function initialAnswer(type: TypeCode) {
  return isChoice(type) ? { options: [{ id: 'A', text: '' }, { id: 'B', text: '' }] } : {};
}

export function createBody(courseId: string, draft: Draft) {
  const { typeCode, difficulty, stem, explanation, answer, options } = draft;
  return {
    courseId, typeCode, difficulty, stem, explanation,
    ...(isChoice(typeCode) ? { options } : {}),
    answer: typeCode === 'SINGLE_CHOICE' ? [answer] : answer,
  };
}

export function draftFromDetail({ typeCode, difficulty, stem, explanation, content }: Detail): Draft {
  const { options, answer } = content;
  return {
    typeCode, difficulty, stem, explanation,
    options: options?.map(option => ({ ...option })),
    answer: Array.isArray(answer) ? (typeCode === 'SINGLE_CHOICE' ? answer[0] : [...answer]) : answer,
  };
}

export function answerLabel(answer: Answer) {
  if (typeof answer === 'boolean') return answer ? '正确' : '错误';
  return Array.isArray(answer) ? answer.join('、') : answer;
}
