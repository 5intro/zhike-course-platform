import { useQuery } from '@tanstack/react-query';
import { api } from './http/client';

interface AcademicOptions {
  codes: string[];
  terms: string[];
  grades: string[];
  majors: string[];
  sections: string[];
  today: string;
}
export function useAcademicOptions(open: boolean) {
  return useQuery({
    queryKey: ['academic-options'],
    queryFn: ({ signal }) => api<AcademicOptions>('/academic-options', { signal }),
    enabled: open,
  });
}
export function choices(values: string[] = [], current?: string) {
  const items = values.map(value => ({ value, label: value }));
  if (current && !values.includes(current)) items.push({ value: current, label: current + '（原值）' });
  return items;
}
export function termLabel(term: string) {
  return term.replace(/^(\d{4}-\d{4})-([12])$/, (_, year, part) =>
    year + ' 学年 · 第' + (part === '1' ? '一' : '二') + '学期');
}
