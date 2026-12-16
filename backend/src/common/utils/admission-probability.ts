export interface AdmissionRankYearData {
  year?: number;
  minRank?: number | null;
}

function probabilityFromRank(userRank: number, referenceRank: number): number {
  if (!Number.isFinite(userRank) || !Number.isFinite(referenceRank) || userRank <= 0 || referenceRank <= 0) return 0;
  const ratio = userRank / referenceRank;
  if (ratio <= 0.75) return 96;
  if (ratio <= 0.9) return 90 - (ratio - 0.75) * 80;
  if (ratio <= 1) return 78 - (ratio - 0.9) * 180;
  if (ratio <= 1.12) return 58 - (ratio - 1) * 250;
  if (ratio <= 1.3) return 28 - (ratio - 1.12) * 100;
  return Math.max(3, 10 - (ratio - 1.3) * 10);
}

export function calculateAdmissionProbability(userRank?: number, yearData: AdmissionRankYearData[] = []): number | undefined {
  const rank = Number(userRank);
  if (!Number.isFinite(rank) || rank <= 0) return undefined;
  const valid = yearData
    .map((item) => ({
      year: Number(item?.year) || new Date().getFullYear(),
      minRank: Number(item?.minRank),
    }))
    .filter((item) => Number.isFinite(item.minRank) && item.minRank > 0)
    .sort((a, b) => b.year - a.year);
  if (!valid.length) return undefined;
  let weightSum = 0;
  let scoreSum = 0;
  valid.slice(0, 5).forEach((item, index) => {
    const weight = Math.pow(0.82, index);
    weightSum += weight;
    scoreSum += probabilityFromRank(rank, item.minRank) * weight;
  });
  return Math.max(0, Math.min(99, Math.round(scoreSum / weightSum)));
}
