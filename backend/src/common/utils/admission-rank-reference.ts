export interface AdmissionRankReference {
  year: number;
  minRank: number;
}

export function normalizeAdmissionRankYearData(data: Array<{ year?: number; minRank?: number | null }> = []): AdmissionRankReference[] {
  const byYear = new Map<number, number>();
  for (const item of data) {
    const year = Math.round(Number(item?.year));
    const minRank = Math.round(Number(item?.minRank));
    if (!Number.isFinite(year) || !Number.isFinite(minRank) || year <= 0 || minRank <= 0) continue;
    const existing = byYear.get(year);
    if (!existing || minRank < existing) byYear.set(year, minRank);
  }
  return Array.from(byYear.entries())
    .map(([year, minRank]) => ({ year, minRank }))
    .sort((a, b) => b.year - a.year);
}

export function pickStrictestAdmissionRank(
  data: AdmissionRankReference[],
  fallbackRank: number,
  fallbackYear: number,
): AdmissionRankReference | undefined {
  const valid = normalizeAdmissionRankYearData(data);
  if (valid.length > 0) {
    return valid.reduce((strictest, item) => item.minRank < strictest.minRank ? item : strictest, valid[0]);
  }
  const rank = Math.round(Number(fallbackRank));
  if (!Number.isFinite(rank) || rank <= 0) return undefined;
  return { year: Math.round(Number(fallbackYear)) || new Date().getFullYear(), minRank: rank };
}

export function calculateWeightedAdmissionReferenceRank(
  data: AdmissionRankReference[],
  fallbackRank: number,
): number | undefined {
  const valid = normalizeAdmissionRankYearData(data);
  if (!valid.length) return Number.isFinite(Number(fallbackRank)) ? Math.round(Number(fallbackRank)) : undefined;
  let weightSum = 0;
  let rankSum = 0;
  valid.slice(0, 5).forEach((item, index) => {
    const weight = Math.pow(0.82, index);
    weightSum += weight;
    rankSum += item.minRank * weight;
  });
  return Math.max(1, Math.round(rankSum / weightSum));
}
