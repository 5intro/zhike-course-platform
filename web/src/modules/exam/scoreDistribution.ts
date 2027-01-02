type ScoreBand = {
  readonly label: string;
  readonly count: number;
};

export type ScoreDistributionData = {
  readonly graded: number;
  readonly pending: number;
  readonly distribution: readonly ScoreBand[];
};

type ScoreRow = ScoreBand & {
  share: { percent: number; label: string } | null;
};

type ScoreDistributionView =
  | { status: 'valid'; pending: number; graded: number; rows: ScoreRow[] }
  | { status: 'invalid' | 'mismatch'; pending: number | null };

const scoreLabels = ['<60', '60–69.99', '70–79.99', '80–89.99', '90–100'];

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function scoreShare(count: number, graded: number): NonNullable<ScoreRow['share']> {
  const percent = (count / graded) * 100;
  // Round the integer ratio to tenths of a percent, with exact ties rounded up.
  const denominator = BigInt(graded);
  const tenths = Number((BigInt(count) * 2000n + denominator) / (2n * denominator));
  if (count > 0 && tenths === 0) return { percent, label: '<0.1%' };
  if (count < graded && tenths === 1000) return { percent, label: '>99.9%' };
  return { percent, label: `${tenths / 10}%` };
}

export function buildScoreDistribution(data: ScoreDistributionData): ScoreDistributionView {
  const pending = isCount(data?.pending) ? data.pending : null;
  const graded = data?.graded;
  const bands = data?.distribution;
  if (pending === null || !isCount(graded) || !Array.isArray(bands) || bands.length !== scoreLabels.length) {
    return { status: 'invalid', pending };
  }

  let total = 0n;
  const labels = new Set<string>();
  for (const band of bands) {
    if (!band || !scoreLabels.includes(band.label) || labels.has(band.label) || !isCount(band.count)) {
      return { status: 'invalid', pending };
    }
    labels.add(band.label);
    total += BigInt(band.count);
  }
  if (total !== BigInt(graded)) return { status: 'mismatch', pending };

  return {
    status: 'valid',
    pending,
    graded,
    rows: bands.map(({ label, count }: ScoreBand) => ({
      label,
      count,
      share: graded === 0 ? null : scoreShare(count, graded),
    })),
  };
}
