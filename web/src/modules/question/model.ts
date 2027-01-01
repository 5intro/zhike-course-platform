export type TypeCode = 'SINGLE_CHOICE' | 'MULTI_CHOICE' | 'TRUE_FALSE' | 'SHORT_ANSWER';
export type Difficulty = 'EASY' | 'MEDIUM' | 'HARD';
export const difficulties = { EASY: '简单', MEDIUM: '中等', HARD: '困难' };
export interface TypeName { typeCode: TypeCode; displayName: string }
export interface Catalog { courseTitle: string; readOnly: boolean; types: TypeName[] }
export interface Summary {
  id: string;
  typeCode: TypeCode;
  difficulty: Difficulty;
  stem: string;
  version: number;
}
export interface Option { id: string; text: string }
export type Answer = string[] | boolean | string;
export interface Detail extends Summary {
  explanation: string;
  content: { options?: Option[]; answer: Answer };
}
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

export function answerLabel(answer: Answer) {
  if (typeof answer === 'boolean') return answer ? '正确' : '错误';
  return Array.isArray(answer) ? answer.join('、') : answer;
}
