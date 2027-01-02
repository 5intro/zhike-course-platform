export interface GradeStatusFields {
  highestScore: number | null;
  latestScore: number | null;
  submissionCount: number;
}

export const gradeStatusLabels = {
  unavailable: '成绩状态暂不可判定',
  notSubmitted: '未提交',
  noScore: '已提交，暂无分',
  highestOnly: '最近暂无分，保留最高有效分',
  highestZeroOnly: '最近暂无分，最高有效分为 0',
  latestZeroBelowHighest: '最近为有效 0 分，低于最高分',
  latestZeroMatchesHighest: '最近为有效 0 分，与最高分相同',
  belowHighest: '最近得分低于最高分',
  matchesHighest: '最近得分与最高分相同',
} as const;

type GradeStatus = keyof typeof gradeStatusLabels;

function isScoreOrNull(value: unknown): boolean {
  return value === null || (typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100);
}

export function classifyGradeStatus({
  highestScore,
  latestScore,
  submissionCount,
}: GradeStatusFields): GradeStatus {
  if (!Number.isSafeInteger(submissionCount) || submissionCount < 0
    || !isScoreOrNull(highestScore) || !isScoreOrNull(latestScore)) {
    return 'unavailable';
  }

  if (submissionCount === 0) {
    return highestScore === null && latestScore === null ? 'notSubmitted' : 'unavailable';
  }

  if (latestScore === null) {
    if (highestScore === null) return 'noScore';
    return highestScore === 0 ? 'highestZeroOnly' : 'highestOnly';
  }

  if (highestScore === null || latestScore > highestScore) return 'unavailable';
  if (latestScore === 0) return highestScore === 0 ? 'latestZeroMatchesHighest' : 'latestZeroBelowHighest';
  return latestScore === highestScore ? 'matchesHighest' : 'belowHighest';
}
