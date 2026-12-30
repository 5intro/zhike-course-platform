export interface Course { id: string; code: string; term: string; title: string; intro: string; syllabus: string; status: 'DRAFT' | 'OPEN' | 'ARCHIVED'; version: number; teacherNames: string }
export const courseStatus = { DRAFT: { label: '草稿', color: 'default' }, OPEN: { label: '已开放', color: 'success' }, ARCHIVED: { label: '已归档', color: 'default' } };
