export type Visibility = 'PUBLIC' | 'HIDDEN';
export type SubmissionKind = 'SAMPLE' | 'FORMAL';
export type SubmissionStatus = 'QUEUED' | 'COMPILING' | 'RUNNING' | 'COMPLETED' | 'INFRA_FAILED' | 'CANCELLED';
export type Verdict = 'AC' | 'WA' | 'CE' | 'RE' | 'TLE' | 'MLE' | 'OLE';

export interface ExperimentSummary {
  id: string;
  courseId: string;
  title: string;
  status: 'DRAFT' | 'PUBLISHED';
  hasDraft: boolean;
  version: number;
  experimentVersionId: string;
  publishedVersionId: string | null;
  opensAt: string;
  closesAt: string;
  serverTime: string;
  highestScore: number | null;
}

export interface CaseInput {
  stdin: string;
  expectedOutput: string;
  visibility: Visibility;
}

export interface ExperimentInput {
  courseId: string;
  title: string;
  description: string;
  inputDescription: string;
  outputDescription: string;
  opensAt: string;
  closesAt: string;
  timeLimitMs: number;
  memoryLimitMiB: number;
  classIds: string[];
  knowledgePointIds: string[];
  cases: CaseInput[];
  version?: number;
}

export interface ExperimentDetail extends ExperimentSummary {
  description: string;
  inputDescription: string;
  outputDescription: string;
  timeLimitMs: number;
  memoryLimitMiB: number;
  classIds: string[];
  knowledgePointIds: string[];
  cases: (CaseInput & { id: string })[];
  acceptingSubmissions: boolean;
  judgeAvailable: boolean;
}

export interface FrozenSubmissionVersion {
  submissionId: string;
  experimentId: string;
  experimentVersionId: string;
  versionNo: number;
  kind: SubmissionKind;
  title: string;
  description: string;
  inputDescription: string;
  outputDescription: string;
  opensAt: string;
  closesAt: string;
  publishedAt: string;
  timeLimitMs: number;
  memoryLimitMiB: number;
  language: 'c';
  comparatorVersion: string;
  cases: (CaseInput & { id: string; caseNumber: number })[];
}

export interface CaseResult {
  caseId: string;
  caseNumber: number;
  verdict: Verdict;
  runTimeMs: number | null;
  peakMemoryKiB: number | null;
  stdout: string | null;
  stderr: string | null;
}

export interface Submission {
  id: string;
  experimentId: string;
  experimentVersionId: string;
  studentId: string;
  studentName: string;
  studentNo: string;
  kind: SubmissionKind;
  status: SubmissionStatus;
  verdict: Verdict | null;
  score: number | null;
  createdAt: string;
  finishedAt: string | null;
  compileMessage: string | null;
  runTimeMs: number | null;
  peakMemoryKiB: number | null;
  caseResults: CaseResult[];
  sourceCode?: string | null;
  rejudgedFromId?: string | null;
  rejudgeReason?: string | null;
  statusMessage?: string | null;
  pollAfterMs: number | null;
}

export interface Grade {
  studentId: string;
  studentName: string;
  studentNo: string;
  highestScore: number | null;
  latestScore: number | null;
  submissionCount: number;
}

export interface KnowledgePoint {
  id: string;
  name: string;
}

export const verdictLabels: Record<Verdict, { label: string; color: string }> = {
  AC: { label: '通过', color: 'success' },
  WA: { label: '答案错误', color: 'error' },
  CE: { label: '编译错误', color: 'error' },
  RE: { label: '运行错误', color: 'error' },
  TLE: { label: '时间超限', color: 'warning' },
  MLE: { label: '内存超限', color: 'warning' },
  OLE: { label: '输出超限', color: 'warning' },
};

const submissionLabels: Record<SubmissionStatus, { label: string; color: string }> = {
  QUEUED: { label: '排队中', color: 'processing' },
  COMPILING: { label: '编译中', color: 'processing' },
  RUNNING: { label: '评测中', color: 'processing' },
  COMPLETED: { label: '评测完成', color: 'success' },
  INFRA_FAILED: { label: '评测服务故障', color: 'warning' },
  CANCELLED: { label: '已取消', color: 'default' },
};

export function submissionBadge({ status, verdict }: Pick<Submission, 'status' | 'verdict'>) {
  return status === 'COMPLETED' && verdict ? verdictLabels[verdict] : submissionLabels[status];
}

export function inProgress(status: SubmissionStatus) {
  return status === 'QUEUED' || status === 'COMPILING' || status === 'RUNNING';
}

export function pollSubmission(submission?: Submission): false | number {
  return submission && inProgress(submission.status) ? Math.max(1000, submission.pollAfterMs ?? 2000) : false;
}

export function pollHistory(items?: Submission[]): false | number {
  const intervals = (items ?? []).map(pollSubmission).filter((interval): interval is number => interval !== false);
  return intervals.length ? Math.min(...intervals) : false;
}

export function experimentBadge(experiment: ExperimentSummary) {
  if (experiment.status === 'DRAFT') return { label: '草稿', color: 'default' };
  if (experiment.hasDraft) return { label: '已发布', color: 'blue' };
  const now = Date.parse(experiment.serverTime);
  if (now < Date.parse(experiment.opensAt)) return { label: '待开放', color: 'blue' };
  if (now >= Date.parse(experiment.closesAt)) return { label: '已截止', color: 'default' };
  return { label: '进行中', color: 'success' };
}

const dateTime = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', year: 'numeric',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export function showDate(value: string | null) {
  return value && Number.isFinite(Date.parse(value)) ? dateTime.format(new Date(value)) : '—';
}

// datetime-local has no timezone. Treat editor input as explicit Beijing time, independent of the device.
export function beijingDateInput(value: string) {
  return new Date(Date.parse(value) + 8 * 60 * 60 * 1000).toISOString().slice(0, 19);
}

export function fromBeijingDateInput(value: string) {
  return new Date(`${value}+08:00`).toISOString();
}

export function formatScore(value: number | null) {
  return value === null ? '—' : Number(value).toFixed(2);
}

export const SOURCE_LIMIT = 64 * 1024;
export const utf8Size = (value: string) => new TextEncoder().encode(value).length;

export function checkCases(cases: CaseInput[]) {
  if (cases.length > 10) return '最多配置 10 个测试用例。';
  let totalBytes = 0;
  for (const [index, testCase] of cases.entries()) {
    const inputBytes = utf8Size(testCase.stdin);
    const outputBytes = utf8Size(testCase.expectedOutput);
    if (inputBytes > 128 * 1024 || outputBytes > 64 * 1024) {
      return `用例 ${index + 1} 的输入最多 128 KiB，期望输出最多 64 KiB。`;
    }
    totalBytes += inputBytes + outputBytes;
  }
  return totalBytes > 512 * 1024 ? '全部用例的输入与期望输出合计最多 512 KiB。' : null;
}

export interface ActionRequest {
  fingerprint: string;
  key: string;
}

// Repeat the original key after an ambiguous response, but use a new key for different input.
export function requestFor(previous: ActionRequest | undefined, value: unknown, generateKey = () => crypto.randomUUID()): ActionRequest {
  const fingerprint = JSON.stringify(value);
  return previous?.fingerprint === fingerprint ? previous : { fingerprint, key: generateKey() };
}
