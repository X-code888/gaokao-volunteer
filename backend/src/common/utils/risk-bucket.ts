export type AdmissionRiskLevel = '冲' | '稳' | '保' | '垫底';

export interface AdmissionRiskInput {
  admissionProbability?: number | null;
  strictestAdmissionProbability?: number | null;
  referenceRank?: number | null;
  userRank?: number | null;
  currentRiskLevel?: string | null;
  keepBottom?: boolean;
}

function finite(value: unknown): number | undefined {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : undefined;
}

function probabilityFromRank(referenceRank?: number | null, userRank?: number | null): number | undefined {
  const ref = finite(referenceRank);
  const user = finite(userRank);
  if (!ref || !user || ref <= 0 || user <= 0) return undefined;
  const ratio = user / ref;
  if (ratio <= 0.85) return 88;
  if (ratio <= 1) return 72;
  if (ratio <= 1.15) return 45;
  if (ratio <= 1.35) return 20;
  return 8;
}

export function classifyAdmissionRisk(input: AdmissionRiskInput): AdmissionRiskLevel {
  const p = finite(input.strictestAdmissionProbability) ?? finite(input.admissionProbability) ?? probabilityFromRank(input.referenceRank, input.userRank);
  const current = String(input.currentRiskLevel || '').trim();
  const keepBottom = input.keepBottom !== false;
  if (p === undefined) {
    if (['冲', '稳', '保', '垫底'].includes(current)) return current === '垫底' && !keepBottom ? '保' : current as AdmissionRiskLevel;
    return '稳';
  }
  if (p < 20) return keepBottom ? '垫底' : '冲';
  if (p < 50) return '冲';
  if (p < 78) return '稳';
  return '保';
}

export function isAdmissionRecommendationEligible(input: AdmissionRiskInput): boolean {
  const comprehensive = finite(input.admissionProbability);
  const strictest = finite(input.strictestAdmissionProbability);
  const level = classifyAdmissionRisk(input);
  if (level === '垫底') return false;
  if (strictest !== undefined && strictest < 8) return false;
  if (comprehensive !== undefined && comprehensive < 15) return false;
  return true;
}
