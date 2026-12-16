import { classifyAdmissionRisk } from '../../../common/utils/risk-bucket';

export type OrderedVolunteerType = '冲' | '稳' | '保';

export interface VolunteerOrderingCandidate {
  collegeName: string;
  majorName?: string;
  majorGroup?: string;
  majorGroupMajors?: string[];
  riskLevel?: string;
  avgRank?: number;
  admissionProbability?: number;
  strictestAdmissionProbability?: number;
  is985?: boolean;
  is211?: boolean;
  isDoubleFirstClass?: boolean;
  collegeLevel?: string;
  collegeNature?: string;
  majorCategory?: string;
  majorDegree?: string;
  averageSalary?: number;
  employmentRate?: number;
  collegeProvince?: string;
  collegeCity?: string;
}

export interface VolunteerOrderingContext {
  userRank: number;
  subjectType?: string;
  targetMajors?: string[];
  collegePreference?: string[];
  regionPreference?: string[];
  familyCondition?: string;
}

export interface VolunteerOrderScore {
  orderScore: number;
  valueScore: number;
  probabilityAdjustment: number;
  probability: number;
  type: OrderedVolunteerType;
}

const HIGH_VALUE_MAJORS = [
  '计算机', '软件', '信息安全', '网络安全', '人工智能', '数据科学', '物联网', '电子信息', '电子', '通信',
  '微电子', '集成电路', '电气', '自动化', '机器人工程', '智能制造', '口腔', '临床', '会计', '审计',
];

const LOW_VALUE_MAJORS = [
  '土木', '建筑', '城乡规划', '风景园林', '材料', '化学', '环境', '生物', '地质', '采矿', '矿业',
  '纺织', '新闻', '传播', '哲学', '历史学', '物理学', '数学与应用数学',
];

const LOW_OPPORTUNITY_PROVINCES = ['西藏', '青海', '宁夏', '新疆', '甘肃', '内蒙古', '黑龙江', '吉林', '广西', '贵州', '云南'];

export function getVolunteerOrderScore(
  item: VolunteerOrderingCandidate,
  context: VolunteerOrderingContext,
): VolunteerOrderScore {
  const type = classifyVolunteerType(item, context.userRank);
  const probability = normalizeProbability(item.admissionProbability) ?? riskLevelProbability(type);
  const valueScore = getVolunteerValueScore(item, context);
  const probabilityAdjustment = getProbabilityAdjustment(probability, type);
  const orderScore = clamp(valueScore + probabilityAdjustment, 0, 120);
  return {
    orderScore,
    valueScore,
    probabilityAdjustment,
    probability,
    type,
  };
}

export function sortVolunteerCandidatesByPreference<T extends VolunteerOrderingCandidate>(
  items: T[],
  context: VolunteerOrderingContext,
): T[] {
  return [...items].sort((a, b) => compareVolunteerPreference(a, b, context));
}

export function compareVolunteerPreference<T extends VolunteerOrderingCandidate>(
  a: T,
  b: T,
  context: VolunteerOrderingContext,
): number {
  const aScore = getVolunteerOrderScore(a, context);
  const bScore = getVolunteerOrderScore(b, context);
  const scoreDiff = bScore.orderScore - aScore.orderScore;
  if (Math.abs(scoreDiff) >= 0.01) return scoreDiff;
  const valueDiff = bScore.valueScore - aScore.valueScore;
  if (Math.abs(valueDiff) >= 0.01) return valueDiff;
  return (a.avgRank || Number.MAX_SAFE_INTEGER) - (b.avgRank || Number.MAX_SAFE_INTEGER);
}

export function classifyVolunteerType(item: VolunteerOrderingCandidate, userRank: number): OrderedVolunteerType {
  const level = classifyAdmissionRisk({
    admissionProbability: item.admissionProbability,
    strictestAdmissionProbability: item.strictestAdmissionProbability,
    referenceRank: item.avgRank,
    userRank,
    currentRiskLevel: item.riskLevel,
  });
  return level === '垫底' ? '保' : level;
}

function getVolunteerValueScore(item: VolunteerOrderingCandidate, context: VolunteerOrderingContext): number {
  let score = 45;
  if (item.is985) score += 24;
  if (item.is211) score += 16;
  if (item.isDoubleFirstClass) score += 10;
  if (/省属重点|重点|双一流|211|985/.test(item.collegeLevel || '')) score += 6;
  if (item.collegeNature === '公办') score += 4;
  if (context.collegePreference?.some(college => item.collegeName.includes(college) || college.includes(item.collegeName))) score += 8;
  if (context.targetMajors?.some(major => matchesMajor(item, major))) score += 12;
  if (context.regionPreference?.length) {
    if (matchesRegion(item, context.regionPreference)) score += 5;
  } else if (LOW_OPPORTUNITY_PROVINCES.some(province => [item.collegeProvince, item.collegeCity].filter(Boolean).join('').includes(province))) {
    score -= 10;
  }
  if (item.averageSalary && item.averageSalary >= 12000) score += 6;
  if (item.averageSalary && item.averageSalary < 5000) score -= 5;
  if (item.employmentRate && item.employmentRate >= 90) score += 3;
  if (item.employmentRate && item.employmentRate > 0 && item.employmentRate < 75) score -= 4;

  const majorText = [item.majorName, item.majorCategory, ...(item.majorGroupMajors || [])].filter(Boolean).join(' ');
  if (HIGH_VALUE_MAJORS.some(keyword => majorText.includes(keyword))) score += 9;
  if (LOW_VALUE_MAJORS.some(keyword => majorText.includes(keyword))) score -= context.familyCondition === '普通' ? 12 : 8;
  return clamp(score, 0, 100);
}

function getProbabilityAdjustment(probability: number, type: OrderedVolunteerType): number {
  if (type === '冲') {
    if (probability < 30) return -12;
    if (probability <= 55) return 4;
    return 0;
  }
  if (type === '稳') {
    if (probability >= 60 && probability <= 85) return 7;
    if (probability > 90) return -6;
    return 0;
  }
  if (probability >= 80 && probability <= 92) return 4;
  if (probability > 94) return -10;
  return -4;
}

function riskLevelProbability(type: OrderedVolunteerType): number {
  if (type === '冲') return 45;
  if (type === '稳') return 72;
  return 86;
}

function matchesMajor(item: VolunteerOrderingCandidate, target: string): boolean {
  const normalizedTarget = stripParentheses(target);
  const candidates = [item.majorName, ...(item.majorGroupMajors || [])].map(value => stripParentheses(value || ''));
  return candidates.some(value => value && (value.includes(normalizedTarget) || normalizedTarget.includes(value)));
}

function matchesRegion(item: VolunteerOrderingCandidate, regions: string[]): boolean {
  const location = [item.collegeProvince, item.collegeCity].filter(Boolean).join('');
  return regions.some(region => location.includes(region));
}

function stripParentheses(value: string): string {
  return String(value || '').replace(/[\(（].*$/, '').trim();
}

function normalizeProbability(value?: number | null): number | undefined {
  const num = Number(value);
  if (!Number.isFinite(num)) return undefined;
  return clamp(num, 0, 100);
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
