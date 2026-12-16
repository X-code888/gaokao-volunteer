import { Injectable, Logger, NotFoundException, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { calculateAdmissionProbability } from '../../common/utils/admission-probability';
import {
  calculateWeightedAdmissionReferenceRank,
  normalizeAdmissionRankYearData,
  pickStrictestAdmissionRank,
} from '../../common/utils/admission-rank-reference';
import {
  classifyAdmissionRisk,
  isAdmissionRecommendationEligible,
} from '../../common/utils/risk-bucket';
import {
  type AdmissionCategory,
  compareAdmissionCategory,
  inferAdmissionCategory,
  normalizeAdmissionCategory,
} from '../../common/utils/admission-category';
import {
  type BatchCategory,
  normalizeBatchCategory,
  normalizeUserGender,
  userGenderToRequirement,
} from '../../common/utils/batch-context';
import { buildGenderFitEvidence } from '../ai/knowledge/gender-source-audit';
import type { GenderFitEvidence } from '../ai/knowledge/gender-source-audit';

const PLAN_REFERENCE_YEAR = 2026;
const LATEST_ACTUAL_ADMISSION_YEAR = 2025;

type AdmissionReferenceYearDatum = { year: number; minRank: number };

function toAdmissionReferenceYear(year: number): number {
  const safeYear = Math.round(Number(year));
  if (!Number.isFinite(safeYear)) return year;
  return safeYear >= PLAN_REFERENCE_YEAR ? LATEST_ACTUAL_ADMISSION_YEAR : safeYear;
}

function normalizeAdmissionReferenceYearData(
  yearData: AdmissionReferenceYearDatum[],
): AdmissionReferenceYearDatum[] {
  const bestByYear = new Map<number, AdmissionReferenceYearDatum>();
  for (const item of yearData) {
    const year = toAdmissionReferenceYear(Number(item.year));
    const minRank = Math.max(1, Math.round(Number(item.minRank)));
    if (!Number.isFinite(year) || !Number.isFinite(minRank) || minRank <= 0) continue;
    const existing = bestByYear.get(year);
    if (!existing || minRank < existing.minRank) {
      bestByYear.set(year, { year, minRank });
    }
  }
  return normalizeAdmissionRankYearData([...bestByYear.values()]);
}

function latestAdmissionReferenceYear(
  yearData: AdmissionReferenceYearDatum[],
  fallbackYear: number,
): number {
  const normalized = yearData.length > 0 ? normalizeAdmissionReferenceYearData(yearData) : [];
  if (normalized.length > 0) {
    return Math.max(...normalized.map((item) => item.year));
  }
  return toAdmissionReferenceYear(fallbackYear);
}

function canonicalCollegeNameOf(name?: string | null): string {
  const raw = String(name || '').trim();
  if (!raw) return '';
  return raw.replace(/\s*[（(][^（）()]*[）)]\s*$/u, '').trim() || raw;
}

// ---- 类型定义 ----

export interface RecommendationItem {
  collegeName: string;
  canonicalCollegeName?: string;
  collegeCity?: string;
  collegeLevel?: string;
  collegeNature?: string;
  is985: boolean;
  is211: boolean;
  isDoubleFirstClass: boolean;
  majorName: string;
  majorCategory?: string;
  majorDegree?: string;
  categoryMultiplier?: number; // 专业类别乘数（从数据库读取）

  majorGroup?: string;         // 所属专业组代码
  majorGroupName?: string;     // 专业组名称
  majorGroupMajors?: string[]; // 同组其他专业
  majorGroupMajorsCount?: number;
  groupAvgRank?: number | null;
  groupAvgScore?: number | null;
  referenceBasis?: 'major' | 'group_fallback';
  selectionRequirement?: string | null; // 选科要求
  rawBatchName?: string | null;
  collegeCode?: string | null;
  majorCode?: string | null;
  majorFullName?: string | null;
  collegeGroupCode?: string | null;
  majorGroupCode?: string | null;
  planCount?: number | null;
  batchCategory?: string | null;
  genderRequirement?: string | null;
  admissionRemark?: string | null;
  advisoryNote?: string | null;
  heightRequirement?: string | null;
  colorVisionRequirement?: string | null;
  physicalExamTip?: string | null;
  genderFitEvidence?: GenderFitEvidence;
  physicalRestrictionWarnings?: string[];
  physicalRestrictionExcluded?: boolean;

  avgRank: number;
  avgScore: number | null;
  admissionProbability?: number; // 上岸概率（0-100）
  strictestAdmissionProbability?: number; // 按历年最严一年计算的上岸概率
  yearCount: number;
  latestYear: number;
  riskLevel: '冲' | '稳' | '保' | '垫底';
  matchScore?: number;  // 性格匹配度分数
  maxMatchScore?: number;  // 最大匹配分数
  matchDetails?: {            // 匹配详情
    userHollandCode: string;  // 用户的霍兰德代码
    majorHollandCode: string; // 专业的霍兰德代码
    matchedTypes: string[];   // 匹配的类型（中文名）
    matchPercentage: number;  // 匹配百分比
  };

  postgradRate?: number;      // 保研率（百分比）
  hasPostgradQualification?: boolean; // 有保研资格但没有保研率数据时用于展示“可保研”
  collegeId?: number;         // 院校ID（用于详情跳转）
  majorId?: number;           // 专业ID（用于详情跳转）
  collegeDesc?: string;       // 院校简介摘要
  majorDesc?: string;         // 专业简介摘要
  isSpecialMajor?: boolean;
  collegeReviewSummary?: string;
}

export interface RecommendResult {
  rush: RecommendationItem[];
  stable: RecommendationItem[];
  safe: RecommendationItem[];
  bottom?: RecommendationItem[];
  meta: {
    userRank: number;
    rankWarning?: string;
    province: string;
    admissionCategory?: string;
    applicationLevel?: string;
    batchCategory?: string;
    rawBatchName?: string;
    gender?: string;
    subjectType: string;
    equivalentRank?: number;
    yearDetails?: { year: number; rank: number }[];
    rushRange: [number, number];
    stableRange: [number, number];
    safeRange: [number, number];
    totalRush: number;
    totalStable: number;
    totalSafe: number;
    totalBottom?: number;
    preferenceApplied?: string[]; // 已应用的偏好筛选
    error?: string; // 错误信息
  };
}

/** 用户偏好参数 */
export interface UserPreferences {
  regionPreference?: string[];    // 地域偏好
  regionPreferenceMode?: 'soft' | 'hard'; // 地域偏好模式：soft=优先排序，hard=硬过滤
  collegePreference?: string[];   // 院校倾向
  tuitionPreference?: string;     // 学费倾向
  targetMajors?: string[];        // 目标专业
  priorityStrategy?: string;      // 优先策略
  requirePostgrad?: boolean;      // 只看可保研
}

interface TuitionFilterOptions {
  tuitionLimit: number | null;
  allowSinoForeign: boolean;
  allowMinTai: boolean;
  shouldApply: boolean;
  label: string;
}

const GENERIC_TARGET_MAJOR_TERMS = new Set([
  '工程', '技术', '管理', '信息', '科学', '系统', '设计', '应用', '教育', '经济',
  '电子', '机械', '材料', '语言', '文学', '艺术', '专业', '方向', '实验班', '试验班', '实验班类', '试验班类',
  '理科', '工科', '文科', '医科', '农科', '社科', '其他', '综合', '类',
]);

interface TargetMajorCandidate {
  majorName: string;
  majorCategory?: string;
  majorGroup?: string;
  majorGroupName?: string;
  majorGroupMajors?: string[];
}

interface TargetMajorIndex {
  targetTerms: Set<string>;
  expandedTerms: Set<string>;
  relatedCategories: Set<string>;
}

export interface ByCollegeResult {
  college: {
    id: number;
    name: string;
    city: string | null;
    level: string | null;
    nature: string | null;
    is985: boolean;
    is211: boolean;
    isDoubleFirstClass: boolean;
  };
  rush: RecommendationItem[];
  stable: RecommendationItem[];
  safe: RecommendationItem[];
}

/** 专业组推荐结果项 */
export interface MajorGroupItem {
  collegeName: string;
  collegeCity?: string;
  collegeLevel?: string;
  collegeNature?: string;
  is985: boolean;
  is211: boolean;
  isDoubleFirstClass: boolean;
  majorGroup: string;
  majorGroupName?: string;       // 专业组显示名称，如"第01组(物理+化学)"
  selectionRequirement?: string | null;
  avgRank: number;
  avgScore: number | null;
  yearCount: number;
  latestYear: number;
  totalMajors: number;
  majorNames: string[];
  riskLevel: '冲' | '稳' | '保' | '垫底';
  isGroup: true;
  matchScore?: number;
  maxMatchScore?: number;
  matchDetails?: {
    userHollandCode: string;
    majorHollandCode: string;
    matchedTypes: string[];
    matchPercentage: number;
  };
}

/** 专业组推荐结果 */
export interface MajorGroupRecommendResult {
  rush: MajorGroupItem[];
  stable: MajorGroupItem[];
  safe: MajorGroupItem[];
  bottom?: MajorGroupItem[];
  isGroupMode: true;
  meta: {
    userRank: number;
    rankWarning?: string;
    province: string;
    admissionCategory?: string;
    applicationLevel?: string;
    batchCategory?: string;
    rawBatchName?: string;
    gender?: string;
    subjectType: string;
    equivalentRank?: number;
    yearDetails?: { year: number; rank: number }[];
    rushRange: [number, number];
    stableRange: [number, number];
    safeRange: [number, number];
    totalRush: number;
    totalStable: number;
    totalSafe: number;
    totalBottom?: number;
    preferenceApplied?: string[];
  };
}

/** Prisma $queryRaw 返回的原始行 */
interface GroupedAdmissionRow {
  collegeName: string;
  canonicalCollegeName?: string | null;
  majorName: string;
  province?: string | null;
  subjectType?: string | null;
  rawBatchName?: string | null;
  collegeCode?: string | null;
  majorCode?: string | null;
  majorFullName?: string | null;
  collegeGroupCode?: string | null;
  majorGroupCode?: string | null;
  majorGroupName?: string | null;
  selectionRequirement?: string | null;
  planCount?: number | bigint | null;
  batchCategory?: string | null;
  genderRequirement?: string | null;
  admissionRemark?: string | null;
  advisoryNote?: string | null;
  heightRequirement?: string | null;
  colorVisionRequirement?: string | null;
  physicalExamTip?: string | null;
  tipDataVersion?: number | bigint | null;
  groupAvgRank?: number | bigint | null;
  groupAvgScore?: number | bigint | null;
  groupDisplayName?: string | null;
  majorList?: string | null;
  majorRemarkData?: string | null;
  majorCount?: number | bigint | null;
  referenceBasis?: 'major' | 'group_fallback' | string | null;
  avgRank: number | bigint;
  avgScore: number | bigint | null;
  strictestRank?: number | bigint | null;
  yearData?: string | Array<{ year: number; minRank: number }> | null;
  yearCount: number | bigint;
  latestYear: number;
}

type AdmissionTips = {
  admissionRemark: string | null;
  advisoryNote: string | null;
  heightRequirement: string | null;
  colorVisionRequirement: string | null;
  physicalExamTip: string | null;
};

type MajorAdmissionMetadata = AdmissionTips & {
  selectionRequirement?: string | null;
};

type PhysicalProfile = {
  heightCm?: number | null;
  hasColorBlindness?: boolean | null;
  hasColorWeakness?: boolean | null;
};

type PhysicalRestrictionDecision = {
  excluded: boolean;
  warnings: string[];
};

interface MajorGroupIndexRow {
  collegeName: string;
  majorGroup: string;
  groupDisplayName?: string | null;
  batchCategory?: string | null;
  genderRequirement?: string | null;
  rawBatchName?: string | null;
  selectionRequirement?: string | null;
  collegeCode?: string | null;
  majorGroupCode?: string | null;
  planCount?: number | bigint | null;
  admissionRemark?: string | null;
  advisoryNote?: string | null;
  heightRequirement?: string | null;
  colorVisionRequirement?: string | null;
  physicalExamTip?: string | null;
  tipDataVersion?: number | bigint | null;
  avgRank: number | bigint;
  avgScore: number | bigint | null;
  strictestRank?: number | bigint | null;
  yearData?: string | Array<{ year: number; minRank: number }> | null;
  yearCount: number | bigint;
  latestYear: number;
  majorList?: string | null;
  majorRemarkData?: string | null;
  majorCount?: number | bigint | null;
}

type ApplicationLevel = '本科' | '专科' | '全部';

export interface AdmissionBatchOption {
  label: string;
  value: string;
  rawBatchName: string;
  batchCategory: BatchCategory;
  count: number;
}

export interface AdmissionApplicationLevelOption {
  level: ApplicationLevel;
  batches: AdmissionBatchOption[];
}

export interface AdmissionSubjectTypeOption {
  subjectType: string;
  applicationLevels: AdmissionApplicationLevelOption[];
}

export interface AdmissionTrackOption {
  province: string;
  categories: Array<{
    category: AdmissionCategory;
    subjectTypes: AdmissionSubjectTypeOption[];
  }>;
}

const POSTGRAD_QUALIFICATION_PLACEHOLDER_RATE = 1.5;
const DEFAULT_RECOMMENDATION_BUCKET_LIMIT = 2000;
const STRICT_2026_PLAN_PROVINCES = new Set([
  '江苏', '河南', '四川', '河北', '湖南', '江西', '广东', '湖北',
  '甘肃', '福建', '贵州', '山西', '内蒙古', '黑龙江', '重庆', '浙江',
  '山东', '辽宁', '吉林', '宁夏', '上海', '天津', '陕西', '青海',
  '北京', '广西',
]);
const POSTGRAD_QUALIFICATION_ONLY_COLLEGES = new Set([
  '北京电子科技学院',
  '北京物资学院',
  '北京联合大学',
  '北京第二外国语学院',
  '天津职业技术师范大学',
  '天津美术学院',
  '河北地质大学',
  '河北科技大学',
  '河北北方学院',
  '内蒙古医科大学',
  '内蒙古民族大学',
  '辽宁石油化工大学',
  '沈阳体育学院',
  '沈阳音乐学院',
  '大连大学',
  '北华大学',
  '长春师范大学',
  '齐齐哈尔大学',
  '哈尔滨体育学院',
  '上海电力大学',
  '上海应用技术大学',
  '上海工程技术大学',
  '海军军医大学',
  '常州大学',
  '南京财经大学',
  '苏州科技大学',
  '浙江农林大学',
  '浙江财经大学',
  '西湖大学',
  '宁波诺丁汉大学',
  '皖南医学院',
  '安徽建筑大学',
  '闽南师范大学',
  '东华理工大学',
  '景德镇陶瓷大学',
  '齐鲁工业大学',
  '青岛农业大学',
  '山东第一医科大学',
  '郑州轻工业大学',
  '河南医药大学',
  '武汉纺织大学',
  '武汉轻工大学',
  '江汉大学',
  '湖南工商大学',
  '广东药科大学',
  '广州美术学院',
  '广东财经大学',
  '佛山大学',
  '香港中文大学（深圳）',
  '桂林医科大学',
  '广西民族大学',
  '海南医科大学',
  '四川美术学院',
  '陆军军医大学',
  '成都信息工程大学',
  '四川音乐学院',
  '成都大学',
  '贵州民族大学',
  '云南中医药大学',
  '西藏农牧大学',
  '陕西中医药大学',
  '西安邮电大学',
  '空军军医大学',
  '兰州财经大学',
  '北方民族大学',
  '塔里木大学',
  '喀什大学',
]);

type CollegePostgradSource = {
  name?: string | null;
  postgradRate?: Prisma.Decimal | number | string | null;
};

function nullableRoundedNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.round(n);
}

function nullableNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

@Injectable()
export class RecommendService implements OnModuleInit {
  private readonly logger = new Logger(RecommendService.name);

  // ============ 内存缓存（5分钟TTL） ============
  private readonly CACHE_TTL = 30 * 60 * 1000;
  private readonly collegeMapCache = new Map<string, { data: Map<string, any>; expiry: number }>();
  private readonly majorMapCache = new Map<string, { data: Map<string, any>; expiry: number }>();
  private readonly majorGroupMajorsCache = new Map<string, { data: Map<string, string[]>; expiry: number }>();
  private readonly specialMajorSetCache = new Map<string, { data: Set<string>; expiry: number }>();
  private readonly newGaokaoCache = new Map<string, { data: boolean; expiry: number }>();
  private readonly majorGroupCountCache = new Map<string, { data: number; expiry: number }>();
  private readonly scoreRankYearsCache = new Map<string, { data: { year: number }[]; expiry: number }>();
  private readonly scoreRankDataCache = new Map<string, { data: any[]; expiry: number }>();
  private staticCacheWarmPromise: Promise<void> | null = null;

  constructor(private readonly prisma: PrismaService) {}

  async onModuleInit(): Promise<void> {
    if (!this.staticCacheWarmPromise) {
      this.staticCacheWarmPromise = this.prewarmStaticCaches();
    }
    await this.staticCacheWarmPromise;
  }

  private cacheGet<T>(cache: Map<string, { data: T; expiry: number }>, key: string): T | null {
    const entry = cache.get(key);
    if (entry && Date.now() < entry.expiry) return entry.data;
    if (entry) cache.delete(key);
    return null;
  }

  private cacheSet<T>(cache: Map<string, { data: T; expiry: number }>, key: string, data: T): void {
    cache.set(key, { data, expiry: Date.now() + this.CACHE_TTL });
  }

  private async prewarmStaticCaches(): Promise<void> {
    try {
      await Promise.all([
        this.queryCollegeMap(['__warmup__']),
        this.queryMajorMap(['__warmup__']),
        this.warmSpecialMajorSet(),
      ]);
      this.logger.log('推荐静态缓存预热完成');
    } catch (error) {
      this.logger.warn(`推荐静态缓存预热失败: ${error}`);
    }
  }

  private async warmSpecialMajorSet(): Promise<void> {
    const cacheKey = '__special_major_set__';
    if (this.cacheGet(this.specialMajorSetCache, cacheKey)) return;
    const specialMajors = await this.prisma.collegeMajor.findMany({
      where: { isSpecial: true },
      select: {
        collegeId: true,
        major: { select: { name: true } },
      },
    });
    const specialSet = new Set(specialMajors.map((sm) => `${sm.collegeId}|${sm.major.name}`));
    this.cacheSet(this.specialMajorSetCache, cacheKey, specialSet);
  }

  private isPostgradQualificationOnlyCollege(name?: string | null): boolean {
    if (!name) return false;
    return POSTGRAD_QUALIFICATION_ONLY_COLLEGES.has(name);
  }

  private getPostgradInfo(college?: CollegePostgradSource | null): Pick<RecommendationItem, 'postgradRate' | 'hasPostgradQualification'> {
    const rawRate = college?.postgradRate;
    const rate = rawRate === null || rawRate === undefined ? undefined : Number(rawRate);
    const hasRate = rate !== undefined && Number.isFinite(rate) && rate > 0;
    const isQualificationOnlyCollege = this.isPostgradQualificationOnlyCollege(college?.name);
    const isPlaceholderRate = hasRate && rate === POSTGRAD_QUALIFICATION_PLACEHOLDER_RATE;
    const hasOnlyQualification = isQualificationOnlyCollege && (!hasRate || isPlaceholderRate);

    return {
      postgradRate: hasRate && !hasOnlyQualification ? rate : undefined,
      hasPostgradQualification: hasRate || hasOnlyQualification ? true : undefined,
    };
  }

  private isStrict2026PlanProvince(province?: string | null): boolean {
    return STRICT_2026_PLAN_PROVINCES.has(String(province || '').trim());
  }

  private isPostgradEligible(item: Partial<RecommendationItem>): boolean {
    const rate = Number(item.postgradRate);
    return (Number.isFinite(rate) && rate > 0) || item.hasPostgradQualification === true;
  }

  private getTuitionPreferenceLimit(tuitionPreference?: string | null): number | null {
    const raw = String(tuitionPreference || '').trim();
    if (!raw || raw.includes('不限')) return null;
    if (raw.includes('8')) return 8000;
    if (raw.includes('3')) return 30000;
    return null;
  }

  private getTuitionFilterOptions(tuitionPreference?: string | null): TuitionFilterOptions {
    const raw = String(tuitionPreference || '').trim();
    const normalized = raw.replace(/\s+/g, '');
    const tuitionLimit = this.getTuitionPreferenceLimit(raw);
    const allowSinoForeign = /中外合作许可|允许中外合作|含中外合作|中外/.test(normalized);
    const allowMinTai = /闽台合作许可|允许闽台合作|含闽台合作|闽台/.test(normalized);
    return {
      tuitionLimit,
      allowSinoForeign,
      allowMinTai,
      shouldApply: Boolean(raw) || !allowSinoForeign || !allowMinTai,
      label: raw || '默认不含中外/闽台合作',
    };
  }

  private normalizeApplicationLevel(applicationLevel?: string): ApplicationLevel {
    if (applicationLevel === '专科') return '专科';
    if (applicationLevel === '全部') return '全部';
    return '本科';
  }

  private normalizeCategoryForTrack(admissionCategory?: string | null, subjectType?: string | null): AdmissionCategory {
    return normalizeAdmissionCategory(admissionCategory, subjectType);
  }

  private normalizeRecommendationBatchCategory(batchCategory?: string | null): BatchCategory {
    return normalizeBatchCategory(batchCategory, 'regular');
  }

  private normalizeRawBatchName(rawBatchName?: string | null): string | undefined {
    const text = String(rawBatchName || '').trim();
    if (!text || text === '全部' || text === '不限') return undefined;
    return text;
  }

  private formatAdmissionBatchLabel(rawBatchName: string, batchCategory: BatchCategory): string {
    const label = String(rawBatchName || '').trim();
    if (!label) return label;

    const suffixByCategory: Partial<Record<BatchCategory, string>> = {
      early: '提前',
      special: '专项',
      junior: '专科',
      art_sports: '艺体',
      art: '艺术',
      sports: '体育',
    };
    const existingCategoryText: Partial<Record<BatchCategory, RegExp>> = {
      early: /提前/,
      special: /专项/,
      junior: /专科|高职|高专/,
      art_sports: /艺体|艺术体育/,
      art: /艺术|美术|音乐|舞蹈|书法|戏剧|播音|编导/,
      sports: /体育/,
    };

    const suffix = suffixByCategory[batchCategory];
    if (!suffix || existingCategoryText[batchCategory]?.test(label)) return label;
    return `${label}（${suffix}）`;
  }

  private getRawBatchName(item: { rawBatchName?: string | null; batchCategory?: string | null }): string | undefined {
    return this.normalizeRawBatchName(item.rawBatchName);
  }

  private applyRawBatchNameFilterToResult(result: RecommendResult, rawBatchName?: string | null): boolean {
    const normalized = this.normalizeRawBatchName(rawBatchName);
    if (!normalized) return false;
    const filter = (items: RecommendationItem[] = []) => items.filter((item) => this.getRawBatchName(item) === normalized);
    result.rush = filter(result.rush);
    result.stable = filter(result.stable);
    result.safe = filter(result.safe);
    if (result.bottom) result.bottom = filter(result.bottom);
    result.meta.rawBatchName = normalized;
    result.meta.preferenceApplied = Array.from(new Set([...(result.meta.preferenceApplied || []), `批次(${normalized})`]));
    this.refreshRecommendMetaTotals(result);
    return true;
  }

  private normalizeRecommendationGender(gender?: string | null): '男' | '女' | undefined {
    return normalizeUserGender(gender);
  }

  private buildCandidateContextSqlCondition(
    alias = '',
    batchCategory?: string | null,
    gender?: string | null,
    useNormalizedColumns = false,
  ): { sql: string; params: unknown[] } {
    const prefix = alias ? `${alias}.` : '';
    const conditions: string[] = [];
    const params: unknown[] = [];
    const batchColumn = `${prefix}batchCategory`;
    const genderColumn = `${prefix}genderRequirement`;
    const normalizedBatchCategory = this.normalizeRecommendationBatchCategory(batchCategory);
    if (normalizedBatchCategory !== 'all') {
      conditions.push(useNormalizedColumns ? `${batchColumn} = ?` : `COALESCE(${batchColumn}, 'unknown') = ?`);
      params.push(normalizedBatchCategory);
    }

    const genderRequirement = userGenderToRequirement(gender);
    if (genderRequirement) {
      conditions.push(useNormalizedColumns ? `${genderColumn} IN ('unknown', 'both', ?)` : `COALESCE(${genderColumn}, 'unknown') IN ('unknown', 'both', ?)`);
      params.push(genderRequirement);
    } else {
      conditions.push(useNormalizedColumns ? `${genderColumn} IN ('unknown', 'both')` : `COALESCE(${genderColumn}, 'unknown') IN ('unknown', 'both')`);
    }

    return {
      sql: conditions.length ? ` AND ${conditions.join(' AND ')}` : '',
      params,
    };
  }

  private buildCandidateContextPrismaObject(batchCategory?: string | null, gender?: string | null): any {
    const conditions = this.buildCandidateContextPrismaWhere(batchCategory, gender);
    return conditions.length ? { AND: conditions } : {};
  }

  private buildContextCacheKey(batchCategory?: string | null, gender?: string | null): string {
    const normalizedBatchCategory = this.normalizeRecommendationBatchCategory(batchCategory);
    const normalizedGender = this.normalizeRecommendationGender(gender) || '';
    return `${normalizedBatchCategory}:${normalizedGender}`;
  }

  private buildCandidateContextPrismaWhere(batchCategory?: string | null, gender?: string | null): any[] {
    const conditions: any[] = [];
    const normalizedBatchCategory = this.normalizeRecommendationBatchCategory(batchCategory);
    if (normalizedBatchCategory !== 'all') {
      conditions.push({ batchCategory: normalizedBatchCategory });
    }
    const genderRequirement = userGenderToRequirement(gender);
    if (genderRequirement) {
      conditions.push({
        OR: [
          { genderRequirement: null },
          { genderRequirement: 'unknown' },
          { genderRequirement: 'both' },
          { genderRequirement },
        ],
      });
    } else {
      conditions.push({
        OR: [
          { genderRequirement: null },
          { genderRequirement: 'unknown' },
          { genderRequirement: 'both' },
        ],
      });
    }
    return conditions;
  }

  private isSubjectTypeAllowedForCategory(subjectType: string | null | undefined, admissionCategory?: string | null): boolean {
    return inferAdmissionCategory(subjectType) === this.normalizeCategoryForTrack(admissionCategory, subjectType);
  }

  private buildEmptyRecommendResult(
    province: string,
    subjectType: string,
    admissionCategory: AdmissionCategory,
    userRank: number,
    rankWarning?: string,
  ): RecommendResult {
    return {
      rush: [],
      stable: [],
      safe: [],
      bottom: [],
      meta: {
        userRank,
        rankWarning,
        province,
        admissionCategory,
        subjectType,
        rushRange: [0, 0],
        stableRange: [0, 0],
        safeRange: [0, 0],
        totalRush: 0,
        totalStable: 0,
        totalSafe: 0,
        totalBottom: 0,
      },
    };
  }

  // Cache public admission metadata only. Concurrent requests share one database query.
  private readonly trackCache = new Map<string, { value: Promise<AdmissionTrackOption[]>; expires: number }>();

  async getAdmissionTracks(province?: string): Promise<AdmissionTrackOption[]> {
    if (province !== undefined && (typeof province !== 'string' || province.length > 20)) return [];
    const key = province || '';
    const cached = this.trackCache.get(key);
    if (cached && cached.expires > Date.now()) return cached.value;
    this.trackCache.delete(key);
    if (this.trackCache.size >= 40) this.trackCache.delete(this.trackCache.keys().next().value);
    const value = this.loadAdmissionTracks(province);
    this.trackCache.set(key, { value, expires: Date.now() + 300_000 });
    try {
      const rows = await value;
      if (!rows.length && this.trackCache.get(key)?.value === value) this.trackCache.delete(key);
      return rows;
    } catch (err) {
      if (this.trackCache.get(key)?.value === value) this.trackCache.delete(key);
      throw err;
    }
  }

  private async loadAdmissionTracks(province?: string): Promise<AdmissionTrackOption[]> {
    const params: any[] = [];
    const provinceCondition = province ? 'AND province = ?' : '';
    if (province) params.push(province);

    const rows = await this.prisma.$queryRawUnsafe(
      `
        SELECT
          province,
          COALESCE(NULLIF(admissionCategory, ''), '普通类') AS admissionCategory,
          subjectType,
          CASE
            WHEN COALESCE(batchCategory, '') = 'junior'
              OR COALESCE(rawBatchName, batch, '') REGEXP '专科|高职|高专'
            THEN '专科'
            ELSE '本科'
          END AS applicationLevel,
          COALESCE(NULLIF(batchCategory, ''), 'unknown') AS batchCategory,
          COALESCE(NULLIF(rawBatchName, ''), NULLIF(batch, ''), '') AS rawBatchName,
          COUNT(*) AS count
        FROM major_admission_scores
        WHERE year = 2026
          AND province IS NOT NULL
          AND province <> ''
          AND subjectType IS NOT NULL
          AND subjectType <> ''
          ${provinceCondition}
        GROUP BY
          province,
          COALESCE(NULLIF(admissionCategory, ''), '普通类'),
          subjectType,
          applicationLevel,
          COALESCE(NULLIF(batchCategory, ''), 'unknown'),
          COALESCE(NULLIF(rawBatchName, ''), NULLIF(batch, ''), '')
        ORDER BY province ASC, subjectType ASC, count DESC
      `,
      ...params,
    ) as Array<{
      province: string;
      admissionCategory: string | null;
      subjectType: string;
      applicationLevel: string;
      batchCategory: string | null;
      rawBatchName: string | null;
      count: number | bigint;
    }>;

    const provinceMap = new Map<string, Map<AdmissionCategory, Map<string, Map<ApplicationLevel, Map<string, AdmissionBatchOption>>>>>();
    const ensureMap = <K, V>(map: Map<K, V>, key: K, factory: () => V): V => {
      let value = map.get(key);
      if (!value) {
        value = factory();
        map.set(key, value);
      }
      return value;
    };

    for (const row of rows) {
      const nextProvince = String(row.province || '').trim();
      const nextSubjectType = String(row.subjectType || '').trim();
      if (!nextProvince || !nextSubjectType) continue;
      const category = this.normalizeCategoryForTrack(row.admissionCategory, nextSubjectType);
      const applicationLevel = this.normalizeApplicationLevel(row.applicationLevel) === '专科' ? '专科' : '本科';
      const rawBatchName = this.normalizeRawBatchName(row.rawBatchName)
        || (applicationLevel === '专科' ? '专科批' : '本科批');
      const rowBatchCategory = this.normalizeRecommendationBatchCategory(row.batchCategory);
      const batchCategory = !row.batchCategory || rowBatchCategory === 'unknown' || rowBatchCategory === 'other'
        ? this.normalizeRecommendationBatchCategory(rawBatchName || row.batchCategory)
        : rowBatchCategory;
      const categoryMap = ensureMap(provinceMap, nextProvince, () => new Map());
      const subjectMap = ensureMap(categoryMap, category, () => new Map());
      const levelMap = ensureMap(subjectMap, nextSubjectType, () => new Map());
      const batchMap = ensureMap(levelMap, applicationLevel, () => new Map());
      const batchKey = `${rawBatchName}|${batchCategory}`;
      const existing = batchMap.get(batchKey);
      const count = Number(row.count || 0);
      if (existing) {
        existing.count += count;
      } else {
        batchMap.set(batchKey, {
          label: this.formatAdmissionBatchLabel(rawBatchName, batchCategory),
          value: rawBatchName,
          rawBatchName,
          batchCategory,
          count,
        });
      }
    }

    const levelOrder = new Map<ApplicationLevel, number>([['本科', 0], ['专科', 1], ['全部', 2]]);
    const batchOrder = new Map<string, number>([
      ['regular', 0],
      ['early', 1],
      ['special', 2],
      ['junior', 3],
      ['art_sports', 4],
      ['art', 5],
      ['sports', 6],
      ['other', 8],
      ['unknown', 9],
    ]);

    return Array.from(provinceMap.entries()).map(([nextProvince, categoryMap]) => ({
      province: nextProvince,
      categories: Array.from(categoryMap.entries())
        .sort(([a], [b]) => compareAdmissionCategory(a, b))
        .map(([category, subjectMap]) => ({
          category,
          subjectTypes: Array.from(subjectMap.entries())
            .sort(([a], [b]) => a.localeCompare(b, 'zh-Hans-CN'))
            .map(([subjectType, levelMap]) => ({
              subjectType,
              applicationLevels: Array.from(levelMap.entries())
                .sort(([a], [b]) => (levelOrder.get(a) ?? 99) - (levelOrder.get(b) ?? 99))
                .map(([level, batchMap]) => ({
                  level,
                  batches: Array.from(batchMap.values())
                    .sort((a, b) =>
                      (batchOrder.get(a.batchCategory) ?? 99) - (batchOrder.get(b.batchCategory) ?? 99)
                      || b.count - a.count
                      || a.rawBatchName.localeCompare(b.rawBatchName, 'zh-Hans-CN'),
                    ),
                })),
            })),
        })),
    }));
  }

  private normalizeRecommendationLimit(limit?: number | null): number | undefined {
    if (limit === undefined || limit === null) return undefined;
    const numeric = Number(limit);
    if (!Number.isFinite(numeric)) return undefined;
    const normalized = Math.floor(numeric);
    return normalized > 0 ? normalized : undefined;
  }

  private normalizeRecommendationRequestLimit(limit?: number | null): number | undefined {
    if (limit === undefined || limit === null) return DEFAULT_RECOMMENDATION_BUCKET_LIMIT;
    return this.normalizeRecommendationLimit(limit);
  }

  private hasRecommendationLimit(limit?: number | null): boolean {
    return this.normalizeRecommendationLimit(limit) !== undefined;
  }

  private limitItems<T>(items: T[], limit?: number | null): T[] {
    const normalized = this.normalizeRecommendationLimit(limit);
    return normalized ? items.slice(0, normalized) : items;
  }

  private scaledRecommendationLimit(limit: number | undefined, multiplier: number, minimum = 1): number | undefined {
    const normalized = this.normalizeRecommendationLimit(limit);
    if (normalized === undefined) return undefined;
    return Math.max(minimum, Math.floor(normalized * multiplier));
  }

  private recallRecommendationLimit(limit: number | undefined, multiplier: number, minimum = 0): number | undefined {
    const normalized = this.normalizeRecommendationLimit(limit);
    if (normalized === undefined) return undefined;
    return Math.max(minimum, Math.floor(normalized * multiplier), normalized);
  }

  private recommendationLimitSql(limit: number | undefined): string {
    return this.hasRecommendationLimit(limit) ? ' LIMIT ?' : '';
  }

  private recommendationLimitParams(limit: number | undefined): number[] {
    const normalized = this.normalizeRecommendationLimit(limit);
    return normalized === undefined ? [] : [normalized];
  }

  private formatRecommendationLimit(limit: number | undefined): string {
    const normalized = this.normalizeRecommendationLimit(limit);
    return normalized === undefined ? '不限' : String(normalized);
  }

  private extractMajorNamesFromGroup(group: any): string[] {
    const rawNames = Array.isArray(group?._majorNames)
      ? group._majorNames
      : typeof group?.majorList === 'string'
        ? group.majorList.split('、')
        : [];
    const names: string[] = [];
    const seen = new Set<string>();
    for (const rawName of rawNames) {
      const name = String(rawName || '').trim();
      if (!name || seen.has(name)) continue;
      seen.add(name);
      names.push(name);
    }
    return names;
  }

  private buildEmbeddedMajorGroupMap(groups: any[]): {
    majorGroupMap: Map<string, string[]>;
    missingGroups: { collegeName: string; majorGroup: string }[];
  } {
    const majorGroupMap = new Map<string, string[]>();
    const missingGroups: { collegeName: string; majorGroup: string }[] = [];
    const seenMissing = new Set<string>();

    for (const group of groups) {
      if (!group?.collegeName || !group?.majorGroup) continue;
      const key = `${group.collegeName}|${group.majorGroup}`;
      const majorNames = this.extractMajorNamesFromGroup(group);
      if (majorNames.length > 0) {
        majorGroupMap.set(key, majorNames);
      } else if (!seenMissing.has(key)) {
        seenMissing.add(key);
        missingGroups.push({ collegeName: group.collegeName, majorGroup: group.majorGroup });
      }
    }

    return { majorGroupMap, missingGroups };
  }

  private async queryMajorGroupContextMap(
    rows: GroupedAdmissionRow[],
    province?: string,
    subjectType?: string,
    applicationLevel: ApplicationLevel = '本科',
    batchCategory?: string,
    gender?: string,
  ): Promise<Map<string, MajorGroupIndexRow>> {
    const result = new Map<string, MajorGroupIndexRow>();
    const candidates = rows
      .map((row) => ({
        collegeName: String(row.collegeName || '').trim(),
        majorGroup: String(row.majorGroupCode || '').trim(),
        rawBatchName: String(row.rawBatchName || '').trim(),
        batchCategory: normalizeBatchCategory(row.batchCategory ?? batchCategory, this.normalizeRecommendationBatchCategory(batchCategory)),
        genderRequirement: String(row.genderRequirement || 'unknown').trim() || 'unknown',
      }))
      .filter((row) => row.collegeName && row.majorGroup);
    if (candidates.length === 0 || !province || !subjectType) return result;

    const seen = new Set<string>();
    const pairs = candidates.filter((item) => {
      const key = [
        item.collegeName,
        item.majorGroup,
        item.rawBatchName,
        item.batchCategory,
        item.genderRequirement,
      ].join('|');
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    const effectiveBatchCategory = this.normalizeRecommendationBatchCategory(batchCategory);
    const effectiveGender = this.normalizeRecommendationGender(gender);
    const contextCondition = this.buildCandidateContextSqlCondition('', effectiveBatchCategory, effectiveGender, true);
    const admissionSubjectType = this.normalizeAdmissionSubjectType(subjectType);
    const level = this.normalizeApplicationLevel(applicationLevel);
    const BATCH_SIZE = 80;

    try {
      for (let i = 0; i < pairs.length; i += BATCH_SIZE) {
        const batch = pairs.slice(i, i + BATCH_SIZE);
        const pairWhere = batch
          .map(() => "(collegeName = ? AND majorGroup = ? AND COALESCE(rawBatchName, '') = ? AND COALESCE(batchCategory, 'unknown') = ? AND COALESCE(genderRequirement, 'unknown') = ?)")
          .join(' OR ');
        const queryRows = await this.prisma.$queryRawUnsafe<MajorGroupIndexRow[]>(
          `
            SELECT
              collegeName,
              majorGroup,
              groupDisplayName,
              rawBatchName,
              selectionRequirement,
              sourceCollegeCode AS collegeCode,
              sourceMajorGroupCode AS majorGroupCode,
              planCount,
              avgRank,
              avgScore,
              strictestRank,
              yearData,
              yearCount,
              latestYear,
              majorList,
              majorRemarkData,
              majorCount,
              tipDataVersion,
              admissionRemark,
              advisoryNote,
              heightRequirement,
              colorVisionRequirement,
              physicalExamTip,
              batchCategory,
              genderRequirement
            FROM recommendation_major_group_index
            WHERE province = ?
              AND subjectType = ?
              AND applicationLevel = ?
              ${contextCondition.sql}
              AND (${pairWhere})
          `,
          province,
          admissionSubjectType,
          level,
          ...contextCondition.params,
          ...batch.flatMap((item) => [
            item.collegeName,
            item.majorGroup,
            item.rawBatchName,
            item.batchCategory,
            item.genderRequirement,
          ]),
        );
        for (const row of queryRows) {
          const key = [
            row.collegeName,
            row.majorGroup,
            String(row.rawBatchName || '').trim(),
            String(row.batchCategory || 'unknown').trim() || 'unknown',
            String(row.genderRequirement || 'unknown').trim() || 'unknown',
          ].join('|');
          result.set(key, row);
        }
      }
    } catch (error: any) {
      if (!this.isMissingTableError(error, 'recommendation_major_group_index')) {
        this.logger.warn(`queryMajorGroupContextMap failed: ${error?.message || error}`);
      }
    }

    return result;
  }

  private buildBatchPrismaConditions(applicationLevel?: string): any[] {
    // 当前 MySQL 连接下中文参数会被转成 ??，Prisma contains/startsWith 会失效。
    // ORM 查询统一取回后用 JS 过滤；raw SQL 使用 buildBatchSqlCondition 的 HEX 判断。
    this.normalizeApplicationLevel(applicationLevel);
    return [];
  }

  private buildBatchSqlCondition(applicationLevel?: string, alias = ''): string {
    const level = this.normalizeApplicationLevel(applicationLevel);
    const field = alias ? `${alias}.batch` : 'batch';
    if (level === '全部') return '';
    const hexField = `HEX(${field})`;
    const juniorConditions = [
      // 专科
      `${hexField} LIKE '%E4B893E7A791%'`,
      // 高职
      `${hexField} LIKE '%E9AB98E8818C%'`,
      // 山东普通类二段
      `${hexField} LIKE '%E699AEE9809AE7B1BBE4BA8CE6AEB5%'`,
      // 浙江平行录取二段
      `${hexField} LIKE '%E5B9B3E8A18CE5BD95E58F96E4BA8CE6AEB5%'`,
    ].join(' OR ');
    if (level === '专科') {
      return ` AND (${field} IS NOT NULL AND (${juniorConditions}))`;
    }
    return ` AND (${field} IS NULL OR NOT (${juniorConditions}))`;
  }

  private isJuniorCollegeBatch(batch?: string | null): boolean {
    if (!batch) return false;
    return (
      batch.includes('专科') ||
      batch.includes('高职') ||
      batch.includes('普通类二段') ||
      batch.includes('平行录取二段')
    );
  }

  private matchesApplicationLevelBatch(batch: string | null | undefined, applicationLevel?: string): boolean {
    const level = this.normalizeApplicationLevel(applicationLevel);
    if (level === '全部') return true;
    const isJunior = this.isJuniorCollegeBatch(batch);
    return level === '专科' ? isJunior : !isJunior;
  }

  private filterByApplicationLevelBatch<T extends { batch?: string | null }>(
    rows: T[],
    applicationLevel?: string,
  ): T[] {
    const level = this.normalizeApplicationLevel(applicationLevel);
    if (level === '全部') return rows;
    return rows.filter((row) => this.matchesApplicationLevelBatch(row.batch, level));
  }

  private calculateStrictestProbabilityForReferenceRank(
    userRank: number | undefined,
    referenceRank: number,
    yearData: Array<{ year: number; minRank: number }>,
  ): number | undefined {
    if (!userRank || userRank <= 0) return undefined;

    const validYearData = normalizeAdmissionReferenceYearData(yearData);
    const fallbackYear = validYearData.length > 0
      ? Math.max(...validYearData.map((d) => d.year))
      : new Date().getFullYear();
    const safeReferenceRank = Number.isFinite(referenceRank)
      ? Math.max(1, Math.round(Number(referenceRank)))
      : 0;
    const strictestRank = pickStrictestAdmissionRank(validYearData, safeReferenceRank, fallbackYear);

    if (!strictestRank) return undefined;
    return calculateAdmissionProbability(userRank, [strictestRank]);
  }

  private calculateComprehensiveProbabilityForReferenceRank(
    userRank: number | undefined,
    referenceRank: number,
    yearData: Array<{ year: number; minRank: number }>,
  ): number | undefined {
    if (!userRank || userRank <= 0) return undefined;

    const validYearData = normalizeAdmissionReferenceYearData(yearData);
    if (validYearData.length > 0) {
      return calculateAdmissionProbability(userRank, validYearData);
    }

    const safeReferenceRank = Number.isFinite(referenceRank)
      ? Math.max(1, Math.round(Number(referenceRank)))
      : 0;
    if (!safeReferenceRank) return undefined;
    return calculateAdmissionProbability(userRank, [
      { year: new Date().getFullYear(), minRank: safeReferenceRank },
    ]);
  }

  private calculateAdmissionProbabilities(
    userRank: number | undefined,
    referenceRank: number,
    yearData: Array<{ year: number; minRank: number }>,
  ): Pick<RecommendationItem, 'admissionProbability' | 'strictestAdmissionProbability'> {
    return {
      admissionProbability: this.calculateComprehensiveProbabilityForReferenceRank(
        userRank,
        referenceRank,
        yearData,
      ),
      strictestAdmissionProbability: this.calculateStrictestProbabilityForReferenceRank(
        userRank,
        referenceRank,
        yearData,
      ),
    };
  }

  private calculateWeightedReferenceRank(
    referenceRank: number,
    yearData: Array<{ year: number; minRank: number }>,
  ): number {
    const fallbackRank = Number(referenceRank);
    const safeFallbackRank = Number.isFinite(fallbackRank) && fallbackRank > 0
      ? Math.max(1, Math.round(fallbackRank))
      : 0;
    if (!safeFallbackRank && normalizeAdmissionReferenceYearData(yearData).length === 0) return 0;
    return calculateWeightedAdmissionReferenceRank(
      normalizeAdmissionReferenceYearData(yearData),
      safeFallbackRank,
    ) ?? safeFallbackRank;
  }

  private buildStrictestYearData(referenceRank: number, latestYear: number): Array<{ year: number; minRank: number }> {
    const safeReferenceRank = Math.round(Number(referenceRank));
    if (!Number.isFinite(safeReferenceRank) || safeReferenceRank <= 0) return [];
    const safeLatestYear = Number.isFinite(latestYear) ? Math.round(Number(latestYear)) : new Date().getFullYear();
    return [{ year: toAdmissionReferenceYear(safeLatestYear), minRank: safeReferenceRank }];
  }

  private parseGroupedYearData(
    row: GroupedAdmissionRow,
    fallbackRank: number,
    latestYear: number,
  ): Array<{ year: number; minRank: number }> {
    const raw = row.yearData;
    let parsed: unknown = raw;

    if (typeof raw === 'string') {
      try {
        parsed = JSON.parse(raw);
      } catch {
        parsed = undefined;
      }
    }

    if (Array.isArray(parsed)) {
      const data = normalizeAdmissionReferenceYearData(
        parsed
          .map((item: any) => ({
            year: Number(item?.year),
            minRank: Number(item?.minRank),
          }))
          .filter((item) => Number.isFinite(item.year) && Number.isFinite(item.minRank)),
      );
      if (data.length > 0) return data;
    }

    return this.buildStrictestYearData(fallbackRank, latestYear);
  }

  private compactTipText(value?: string | null, maxLength = 220): string | null {
    const text = String(value || '')
      .replace(/\s+/g, ' ')
      .replace(/^[;；,，、\s]+|[;；,，、\s]+$/g, '')
      .trim();
    if (!text) return null;
    return text.length > maxLength ? `${text.slice(0, maxLength)}...` : text;
  }

  private extractTipByRegex(text: string | null | undefined, regexes: RegExp[]): string | null {
    const source = String(text || '').trim();
    if (!source) return null;
    const parts = source
      .split(/[。；;，,\n]/)
      .map((part) => part.trim())
      .filter(Boolean);
    const matched = parts.filter((part) => regexes.some((regex) => regex.test(part)));
    return this.compactTipText(matched.length ? matched.join('；') : null);
  }

  private buildAdmissionTips(remark?: string | null): AdmissionTips {
    const normalized = this.compactTipText(remark, 500);
    return {
      admissionRemark: normalized,
      advisoryNote: this.extractTipByRegex(normalized, [
        /建议.*报考/,
        /宜.*报考/,
        /慎报/,
        /不宜.*报考/,
        /原则上/,
      ]),
      heightRequirement: this.extractTipByRegex(normalized, [/身高/, /身材/, /体重/]),
      colorVisionRequirement: this.extractTipByRegex(normalized, [/色盲/, /色弱/, /色觉/, /单色识别/]),
      physicalExamTip: this.extractTipByRegex(normalized, [/体检/, /视力/, /裸眼/, /矫正视力/, /听力/, /嗅觉/, /政审/, /面试/]),
    };
  }

  private normalizePhysicalProfile(profile?: PhysicalProfile): Required<PhysicalProfile> {
    const height = Number(profile?.heightCm);
    return {
      heightCm: Number.isFinite(height) && height >= 100 && height <= 230 ? Math.round(height) : null,
      hasColorBlindness: profile?.hasColorBlindness === true ? true : null,
      hasColorWeakness: profile?.hasColorWeakness === true ? true : null,
    };
  }

  private collectPhysicalRestrictionText(item: Partial<RecommendationItem>): string {
    return [
      item.advisoryNote,
      item.heightRequirement,
      item.colorVisionRequirement,
      item.physicalExamTip,
      item.admissionRemark,
    ]
      .map((value) => String(value || '').trim())
      .filter(Boolean)
      .join('；');
  }

  private isHardColorRestriction(text: string, keyword: '色盲' | '色弱'): boolean {
    if (!text.includes(keyword)) return false;
    return (
      new RegExp(`${keyword}.{0,12}(不予录取|不录取|不能录取|不可报考|不得报考|限报|不宜报考|不能报考|不招|禁报)`).test(text) ||
      new RegExp(`(不予录取|不录取|不能录取|不可报考|不得报考|限报|不宜报考|不能报考|不招|禁报).{0,12}${keyword}`).test(text)
    );
  }

  private parseHeightThreshold(text: string, gender?: string | null): number | null {
    const normalizedGender = this.normalizeRecommendationGender(gender);
    const genderPatterns = normalizedGender === '男'
      ? ['男', '男生', '男性']
      : normalizedGender === '女'
        ? ['女', '女生', '女性']
        : [];
    const genericPatterns = ['', '考生', '身高'];
    const prefixes = [...genderPatterns, ...genericPatterns].filter((value, index, arr) => arr.indexOf(value) === index);
    const patterns = prefixes.map((prefix) => (
      prefix
        ? new RegExp(`${prefix}.{0,12}(身高|身长)?.{0,12}(不低于|不低|至少|须达|达到|以上|≥|>=)\\s*(\\d{3})\\s*(cm|厘米|公分)?`)
        : /(身高|身长).{0,12}(不低于|不低|至少|须达|达到|以上|≥|>=)\s*(\d{3})\s*(cm|厘米|公分)?/
    ));
    const thresholds: number[] = [];
    for (const pattern of patterns) {
      const match = text.match(pattern);
      const value = Number(match?.[3]);
      if (Number.isFinite(value) && value >= 100 && value <= 230) thresholds.push(value);
    }
    return thresholds.length ? Math.max(...thresholds) : null;
  }

  private evaluatePhysicalRestriction(
    item: Partial<RecommendationItem>,
    profile?: PhysicalProfile,
    gender?: string | null,
  ): PhysicalRestrictionDecision {
    const normalizedProfile = this.normalizePhysicalProfile(profile);
    const text = this.collectPhysicalRestrictionText(item);
    const warnings: string[] = [];
    if (!text) return { excluded: false, warnings };

    if (normalizedProfile.hasColorBlindness && this.isHardColorRestriction(text, '色盲')) {
      warnings.push('色盲与该专业录取限制冲突');
    }
    if (normalizedProfile.hasColorWeakness && this.isHardColorRestriction(text, '色弱')) {
      warnings.push('色弱与该专业录取限制冲突');
    }

    const minHeight = this.parseHeightThreshold(text, gender);
    if (normalizedProfile.heightCm && minHeight && normalizedProfile.heightCm < minHeight) {
      warnings.push(`身高 ${normalizedProfile.heightCm}cm 低于该专业要求 ${minHeight}cm`);
    }

    return {
      excluded: warnings.length > 0,
      warnings,
    };
  }

  private hasPhysicalProfileRestriction(profile?: PhysicalProfile): boolean {
    const normalizedProfile = this.normalizePhysicalProfile(profile);
    return (
      !!normalizedProfile.heightCm ||
      normalizedProfile.hasColorBlindness === true ||
      normalizedProfile.hasColorWeakness === true
    );
  }

  private applyPhysicalProfileFilter<T extends RecommendationItem>(
    items: T[],
    profile?: PhysicalProfile,
    gender?: string | null,
  ): T[] {
    const normalizedProfile = this.normalizePhysicalProfile(profile);
    const hasUserRestriction =
      !!normalizedProfile.heightCm ||
      normalizedProfile.hasColorBlindness === true ||
      normalizedProfile.hasColorWeakness === true;
    if (!hasUserRestriction) return items;

    const result: T[] = [];
    for (const item of items) {
      const decision = this.evaluatePhysicalRestriction(item, normalizedProfile, gender);
      if (decision.excluded) {
        item.physicalRestrictionWarnings = decision.warnings;
        item.physicalRestrictionExcluded = true;
        continue;
      }
      result.push(item);
    }
    return result;
  }

  private applyPhysicalProfileFilterToResult<T extends RecommendResult | ByCollegeResult>(
    result: T,
    profile?: PhysicalProfile,
    gender?: string | null,
  ): T {
    if (!this.hasPhysicalProfileRestriction(profile)) return result;
    result.rush = this.applyPhysicalProfileFilter(result.rush, profile, gender);
    result.stable = this.applyPhysicalProfileFilter(result.stable, profile, gender);
    result.safe = this.applyPhysicalProfileFilter(result.safe, profile, gender);
    if ('bottom' in result && Array.isArray(result.bottom)) {
      result.bottom = this.applyPhysicalProfileFilter(result.bottom, profile, gender);
    }
    if ('meta' in result) this.refreshRecommendMetaTotals(result as RecommendResult);
    return result;
  }

  private attachGenderFitEvidence<T extends RecommendationItem>(
    item: T,
    gender?: string | null,
  ): T {
    item.genderFitEvidence = buildGenderFitEvidence({
      userGender: gender,
      genderRequirement: item.genderRequirement,
      majorName: item.majorName,
      majorGroupMajors: item.majorGroupMajors,
      rawBatchName: item.rawBatchName,
      admissionRemark: item.admissionRemark,
      advisoryNote: item.advisoryNote,
      heightRequirement: item.heightRequirement,
      colorVisionRequirement: item.colorVisionRequirement,
      physicalExamTip: item.physicalExamTip,
    });
    return item;
  }

  private applyGenderFitEvidenceToResult<T extends RecommendResult | ByCollegeResult>(
    result: T,
    gender?: string | null,
  ): T {
    const apply = (items: RecommendationItem[]) => {
      for (const item of items) this.attachGenderFitEvidence(item, gender);
    };
    apply(result.rush);
    apply(result.stable);
    apply(result.safe);
    if ('bottom' in result && Array.isArray(result.bottom)) apply(result.bottom);
    return result;
  }

  private mergeAdmissionTips(remarks: Array<string | null | undefined>): AdmissionTips {
    const seen = new Set<string>();
    const combined = remarks
      .map((remark) => this.compactTipText(remark, 180))
      .filter((remark): remark is string => !!remark)
      .filter((remark) => {
        if (seen.has(remark)) return false;
        seen.add(remark);
        return true;
      })
      .slice(0, 3)
      .join('；');
    return this.buildAdmissionTips(combined || null);
  }

  private hasPrecomputedTips(source: { tipDataVersion?: number | bigint | null } | null | undefined): boolean {
    return Number(source?.tipDataVersion ?? 0) > 0;
  }

  private tipsFromPrecomputed(source: Partial<AdmissionTips> | null | undefined): AdmissionTips {
    const base = this.buildAdmissionTips(source?.admissionRemark);
    return {
      admissionRemark: this.compactTipText(source?.admissionRemark, 500),
      advisoryNote: this.compactTipText(source?.advisoryNote, 300) || base.advisoryNote,
      heightRequirement: this.compactTipText(source?.heightRequirement, 200) || base.heightRequirement,
      colorVisionRequirement: this.compactTipText(source?.colorVisionRequirement, 200) || base.colorVisionRequirement,
      physicalExamTip: this.compactTipText(source?.physicalExamTip, 200) || base.physicalExamTip,
    };
  }

  private parseMajorRemarkData(raw?: string | null): Map<string, MajorAdmissionMetadata> {
    const result = new Map<string, MajorAdmissionMetadata>();
    if (!raw) return result;
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return result;
      for (const item of parsed) {
        const majorName = String(item?.majorName || '').trim();
        if (!majorName) continue;
        const tips = this.tipsFromPrecomputed({
          admissionRemark: item?.admissionRemark,
          advisoryNote: item?.advisoryNote,
          heightRequirement: item?.heightRequirement,
          colorVisionRequirement: item?.colorVisionRequirement,
          physicalExamTip: item?.physicalExamTip,
        });
        result.set(majorName, {
          ...tips,
          selectionRequirement: this.compactTipText(item?.selectionRequirement, 200),
        });
      }
    } catch {
      return result;
    }
    return result;
  }

  private async queryAdmissionTipMap(
    rows: GroupedAdmissionRow[],
    province?: string,
    subjectType?: string,
    batchCategory?: string,
    gender?: string,
  ): Promise<Map<string, AdmissionTips>> {
    const result = new Map<string, AdmissionTips>();
    const uniqueKeys = new Set<string>();
    const effectiveBatchCategory = this.normalizeRecommendationBatchCategory(batchCategory);
    const genderRequirement = userGenderToRequirement(gender);
    const candidates = rows
      .map((row) => ({
        collegeName: String(row.collegeName || '').trim(),
        majorName: String(row.majorName || '').trim(),
        batchCategory: normalizeBatchCategory(row.batchCategory ?? batchCategory, effectiveBatchCategory),
        genderRequirement: String(row.genderRequirement || 'unknown').trim() || 'unknown',
      }))
      .filter((row) => row.collegeName && row.majorName)
      .filter((row) => {
        const key = `${row.collegeName}|${row.majorName}|${row.batchCategory}|${row.genderRequirement}`;
        if (uniqueKeys.has(key)) return false;
        uniqueKeys.add(key);
        return true;
      });
    if (candidates.length === 0) return result;

    const BATCH_SIZE = 80;
    for (let i = 0; i < candidates.length; i += BATCH_SIZE) {
      const batch = candidates.slice(i, i + BATCH_SIZE);
      const candidateConditions = batch
        .map(() => '(collegeName = ? AND majorName = ? AND COALESCE(batchCategory, ?) = ? AND COALESCE(genderRequirement, \'unknown\') = ?)')
        .join(' OR ');
      const whereClauses = [`(${candidateConditions})`, 'remark IS NOT NULL', "remark <> ''"];
      const params: unknown[] = batch.flatMap((row) => [
        row.collegeName,
        row.majorName,
        row.batchCategory,
        row.batchCategory,
        row.genderRequirement,
      ]);
      if (province) {
        whereClauses.push('province = ?');
        params.push(province);
      }
      if (subjectType) {
        whereClauses.push('subjectType = ?');
        params.push(this.normalizeAdmissionSubjectType(subjectType));
      }
      if (genderRequirement) {
        whereClauses.push("COALESCE(genderRequirement, 'unknown') IN ('unknown', 'both', ?)");
        params.push(genderRequirement);
      }
      const queryRows = await this.prisma.$queryRawUnsafe<Array<{
        collegeName: string;
        majorName: string;
        batchCategory: string | null;
        genderRequirement: string | null;
        remark: string | null;
      }>>(
        `
          SELECT collegeName, majorName, batchCategory, genderRequirement, remark
          FROM major_admission_scores
          WHERE ${whereClauses.join('\n            AND ')}
          ORDER BY year DESC
          LIMIT 600
        `,
        ...params,
      );

      const remarkMap = new Map<string, string[]>();
      for (const row of queryRows) {
        if (!row.remark) continue;
        const key = `${row.collegeName}|${row.majorName}|${normalizeBatchCategory(row.batchCategory, effectiveBatchCategory)}|${row.genderRequirement || 'unknown'}`;
        if (!remarkMap.has(key)) remarkMap.set(key, []);
        remarkMap.get(key)!.push(row.remark);
      }

      for (const row of batch) {
        const key = `${row.collegeName}|${row.majorName}|${row.batchCategory}|${row.genderRequirement}`;
        const remarks = remarkMap.get(key) || [];
        if (remarks.length) result.set(key, this.mergeAdmissionTips(remarks));
      }
    }

    return result;
  }

  private buildMajorGroupAdmissionTipKey(
    collegeName: string,
    majorGroup?: string | null,
    majorName?: string | null,
    batchCategory?: string | null,
    genderRequirement?: string | null,
  ): string {
    return [
      String(collegeName || '').trim(),
      String(majorGroup || '').trim(),
      String(majorName || '').trim(),
      String(batchCategory || 'unknown').trim() || 'unknown',
      String(genderRequirement || 'unknown').trim() || 'unknown',
    ].join('|');
  }

  private isMissingTableError(error: any, tableName: string): boolean {
    const message = String(error?.message || error || '');
    return (
      error?.code === 'P2010' ||
      error?.code === 'ER_NO_SUCH_TABLE' ||
      (message.includes("doesn't exist") && message.includes(tableName)) ||
      (message.includes('no such table') && message.includes(tableName))
    );
  }

  private async queryMajorGroupAdmissionTipMap(
    groups: any[],
    majorGroupMap: Map<string, string[]>,
    province?: string,
    subjectType?: string,
    batchCategory?: string,
    gender?: string,
    maxMajorsPerGroup?: number,
  ): Promise<Map<string, AdmissionTips>> {
    const result = new Map<string, AdmissionTips>();
    const effectiveBatchCategory = this.normalizeRecommendationBatchCategory(batchCategory);
    const admissionSubjectType = subjectType ? this.normalizeAdmissionSubjectType(subjectType) : undefined;
    const groupCandidates: Array<{
      collegeName: string;
      majorGroup: string;
      batchCategory: string;
      genderRequirement: string;
    }> = [];
    const majorCandidates: Array<{
      collegeName: string;
      majorGroup: string;
      majorName: string;
      batchCategory: string;
      genderRequirement: string;
    }> = [];
    const groupRemarkMap = new Map<string, string[]>();
    const majorRemarkMap = new Map<string, string[]>();
    const seenGroups = new Set<string>();
    const seenMajors = new Set<string>();

    const pushRemark = (target: Map<string, string[]>, key: string, remark?: string | null) => {
      const text = this.compactTipText(remark, 500);
      if (!text) return;
      if (!target.has(key)) target.set(key, []);
      target.get(key)!.push(text);
    };

    for (const group of groups || []) {
      const collegeName = String(group?.collegeName || '').trim();
      const majorGroup = String(group?.majorGroup || group?.groupCode || '').trim();
      if (!collegeName || !majorGroup) continue;
      const normalizedBatchCategory = normalizeBatchCategory(group?.batchCategory ?? batchCategory, effectiveBatchCategory);
      const genderRequirement = String(group?.genderRequirement || 'unknown').trim() || 'unknown';
      const groupKey = this.buildMajorGroupAdmissionTipKey(
        collegeName,
        majorGroup,
        null,
        normalizedBatchCategory,
        genderRequirement,
      );
      pushRemark(groupRemarkMap, groupKey, group?.admissionRemark);
      pushRemark(groupRemarkMap, groupKey, group?.remark);
      for (const remark of Array.isArray(group?._remarks) ? group._remarks : []) {
        pushRemark(groupRemarkMap, groupKey, remark);
      }

      const candidateGroupKey = this.buildMajorGroupAdmissionTipKey(
        collegeName,
        majorGroup,
        null,
        normalizedBatchCategory,
        genderRequirement,
      );
      if (!seenGroups.has(candidateGroupKey)) {
        seenGroups.add(candidateGroupKey);
        groupCandidates.push({ collegeName, majorGroup, batchCategory: normalizedBatchCategory, genderRequirement });
      }

      const mapKey = `${collegeName}|${majorGroup}`;
      const majors = (majorGroupMap.get(mapKey) || this.extractMajorNamesFromGroup(group))
        .filter(Boolean);
      const scopedMajors = maxMajorsPerGroup ? majors.slice(0, maxMajorsPerGroup) : majors;
      for (const majorName of scopedMajors) {
        const itemKey = this.buildMajorGroupAdmissionTipKey(
          collegeName,
          majorGroup,
          majorName,
          normalizedBatchCategory,
          genderRequirement,
        );
        if (seenMajors.has(itemKey)) continue;
        seenMajors.add(itemKey);
        majorCandidates.push({ collegeName, majorGroup, majorName, batchCategory: normalizedBatchCategory, genderRequirement });
      }
    }

    const GROUP_BATCH_SIZE = 80;
    try {
      for (let i = 0; i < groupCandidates.length; i += GROUP_BATCH_SIZE) {
        const batch = groupCandidates.slice(i, i + GROUP_BATCH_SIZE);
        const candidateConditions = batch
          .map(() => '(collegeName = ? AND groupCode = ? AND COALESCE(batchCategory, ?) = ? AND COALESCE(genderRequirement, \'unknown\') = ?)')
          .join(' OR ');
        const whereClauses = [`(${candidateConditions})`, 'remark IS NOT NULL', "remark <> ''"];
        const params: unknown[] = batch.flatMap((row) => [
          row.collegeName,
          row.majorGroup,
          row.batchCategory,
          row.batchCategory,
          row.genderRequirement,
        ]);
        if (province) {
          whereClauses.push('province = ?');
          params.push(province);
        }
        if (admissionSubjectType) {
          whereClauses.push('subjectType = ?');
          params.push(admissionSubjectType);
        }
        const queryRows = await this.prisma.$queryRawUnsafe<Array<{
          collegeName: string;
          groupCode: string;
          batchCategory: string | null;
          genderRequirement: string | null;
          remark: string | null;
        }>>(
          `
            SELECT collegeName, groupCode, batchCategory, genderRequirement, remark
            FROM major_groups
            WHERE ${whereClauses.join('\n            AND ')}
            ORDER BY year DESC
            LIMIT 1200
          `,
          ...params,
        );

        for (const row of queryRows) {
          const key = this.buildMajorGroupAdmissionTipKey(
            row.collegeName,
            row.groupCode,
            null,
            normalizeBatchCategory(row.batchCategory, effectiveBatchCategory),
            row.genderRequirement || 'unknown',
          );
          pushRemark(groupRemarkMap, key, row.remark);
        }
      }
    } catch (error: any) {
      if (this.isMissingTableError(error, 'major_groups')) {
        this.logger.warn('major_groups 不可用，专业组提示改用 major_admission_scores 备注补齐');
      } else {
        throw error;
      }
    }

    for (let i = 0; i < groupCandidates.length; i += GROUP_BATCH_SIZE) {
      const batch = groupCandidates.slice(i, i + GROUP_BATCH_SIZE);
      const candidateConditions = batch
        .map(() => '(collegeName = ? AND majorGroup = ? AND COALESCE(batchCategory, ?) = ? AND COALESCE(genderRequirement, \'unknown\') = ?)')
        .join(' OR ');
      const whereClauses = [`(${candidateConditions})`, 'remark IS NOT NULL', "remark <> ''"];
      const params: unknown[] = batch.flatMap((row) => [
        row.collegeName,
        row.majorGroup,
        row.batchCategory,
        row.batchCategory,
        row.genderRequirement,
      ]);
      if (province) {
        whereClauses.push('province = ?');
        params.push(province);
      }
      if (admissionSubjectType) {
        whereClauses.push('subjectType = ?');
        params.push(admissionSubjectType);
      }
      const queryRows = await this.prisma.$queryRawUnsafe<Array<{
        collegeName: string;
        majorGroup: string | null;
        batchCategory: string | null;
        genderRequirement: string | null;
        remark: string | null;
      }>>(
        `
          SELECT collegeName, majorGroup, batchCategory, genderRequirement, remark
          FROM major_admission_scores
          WHERE ${whereClauses.join('\n            AND ')}
          ORDER BY year DESC
          LIMIT 1200
        `,
        ...params,
      );

      for (const row of queryRows) {
        if (!row.majorGroup) continue;
        const key = this.buildMajorGroupAdmissionTipKey(
          row.collegeName,
          row.majorGroup,
          null,
          normalizeBatchCategory(row.batchCategory, effectiveBatchCategory),
          row.genderRequirement || 'unknown',
        );
        pushRemark(groupRemarkMap, key, row.remark);
      }
    }

    const MAJOR_BATCH_SIZE = 60;
    for (let i = 0; i < majorCandidates.length; i += MAJOR_BATCH_SIZE) {
      const batch = majorCandidates.slice(i, i + MAJOR_BATCH_SIZE);
      const candidateConditions = batch
        .map(() => '(collegeName = ? AND majorGroup = ? AND majorName = ? AND COALESCE(batchCategory, ?) = ? AND COALESCE(genderRequirement, \'unknown\') = ?)')
        .join(' OR ');
      const whereClauses = [`(${candidateConditions})`, 'remark IS NOT NULL', "remark <> ''"];
      const params: unknown[] = batch.flatMap((row) => [
        row.collegeName,
        row.majorGroup,
        row.majorName,
        row.batchCategory,
        row.batchCategory,
        row.genderRequirement,
      ]);
      if (province) {
        whereClauses.push('province = ?');
        params.push(province);
      }
      if (admissionSubjectType) {
        whereClauses.push('subjectType = ?');
        params.push(admissionSubjectType);
      }
      const queryRows = await this.prisma.$queryRawUnsafe<Array<{
        collegeName: string;
        majorGroup: string | null;
        majorName: string | null;
        batchCategory: string | null;
        genderRequirement: string | null;
        remark: string | null;
      }>>(
        `
          SELECT collegeName, majorGroup, majorName, batchCategory, genderRequirement, remark
          FROM major_admission_scores
          WHERE ${whereClauses.join('\n            AND ')}
          ORDER BY year DESC
          LIMIT 1200
        `,
        ...params,
      );

      for (const row of queryRows) {
        if (!row.majorGroup || !row.majorName) continue;
        const key = this.buildMajorGroupAdmissionTipKey(
          row.collegeName,
          row.majorGroup,
          row.majorName,
          normalizeBatchCategory(row.batchCategory, effectiveBatchCategory),
          row.genderRequirement || 'unknown',
        );
        pushRemark(majorRemarkMap, key, row.remark);
      }
    }

    for (const [key, remarks] of groupRemarkMap.entries()) {
      result.set(key, this.mergeAdmissionTips(remarks));
    }
    for (const [key, remarks] of majorRemarkMap.entries()) {
      result.set(key, this.mergeAdmissionTips(remarks));
    }

    return result;
  }

  private normalizeRiskLevelByProbability(
    item: RecommendationItem,
    userRank: number | undefined,
    keepBottom = true,
  ): RecommendationItem {
    item.riskLevel = classifyAdmissionRisk({
      admissionProbability: item.admissionProbability,
      strictestAdmissionProbability: item.strictestAdmissionProbability,
      referenceRank: item.avgRank,
      userRank,
      currentRiskLevel: item.riskLevel,
      keepBottom,
    }) as RecommendationItem['riskLevel'];
    return item;
  }

  private recommendationIdentityKey(item: RecommendationItem): string {
    return [
      item.collegeName,
      item.majorGroup || '',
      item.majorName,
      item.batchCategory || '',
      item.rawBatchName || '',
      item.genderRequirement || '',
    ].map((value) => String(value || '').trim()).join('|');
  }

  private dedupeRecommendationItems(items: RecommendationItem[]): RecommendationItem[] {
    const seen = new Set<string>();
    const deduped: RecommendationItem[] = [];
    for (const item of items) {
      const key = this.recommendationIdentityKey(item);
      if (!key.trim() || seen.has(key)) continue;
      seen.add(key);
      deduped.push(item);
    }
    return deduped;
  }

  private dedupeRecommendResult(result: RecommendResult): void {
    result.rush = this.dedupeRecommendationItems(result.rush || []);
    result.stable = this.dedupeRecommendationItems(result.stable || []);
    result.safe = this.dedupeRecommendationItems(result.safe || []);
    if (result.bottom) {
      result.bottom = this.dedupeRecommendationItems(result.bottom);
    }
    this.refreshRecommendMetaTotals(result);
  }

  private rebucketByProbability(
    items: RecommendationItem[],
    userRank: number | undefined,
    keepBottom = true,
  ): { rush: RecommendationItem[]; stable: RecommendationItem[]; safe: RecommendationItem[]; bottom: RecommendationItem[] } {
    const buckets = {
      rush: [] as RecommendationItem[],
      stable: [] as RecommendationItem[],
      safe: [] as RecommendationItem[],
      bottom: [] as RecommendationItem[],
    };

    for (const item of items) {
      if (!isAdmissionRecommendationEligible({
        admissionProbability: item.admissionProbability,
        strictestAdmissionProbability: item.strictestAdmissionProbability,
        referenceRank: item.avgRank,
        userRank,
        currentRiskLevel: item.riskLevel,
      })) {
        continue;
      }

      this.normalizeRiskLevelByProbability(item, userRank, keepBottom);
      if (item.riskLevel === '垫底') {
        buckets.bottom.push(item);
      } else if (item.riskLevel === '保') {
        buckets.safe.push(item);
      } else if (item.riskLevel === '稳') {
        buckets.stable.push(item);
      } else {
        buckets.rush.push(item);
      }
    }

    return buckets;
  }

  private isReferenceRankInRecallWindow(
    referenceRank: number,
    lowRank: number,
    highRank: number,
  ): boolean {
    if (!Number.isFinite(referenceRank) || referenceRank <= 0) return false;
    return referenceRank >= lowRank && referenceRank <= highRank;
  }

  private refreshRecommendMetaTotals(result: RecommendResult): void {
    result.meta.totalRush = result.rush.length;
    result.meta.totalStable = result.stable.length;
    result.meta.totalSafe = result.safe.length;
    if (result.bottom) {
      result.meta.totalBottom = result.bottom.length;
    }
  }

  private shouldBucketByScore(userScore?: number, userRank?: number): boolean {
    return (!userRank || userRank <= 0) && !!userScore && userScore > 0;
  }

  private finalizeRecommendBuckets(
    result: RecommendResult,
    userRank: number | undefined,
    limit?: number,
    keepBottom = true,
  ): RecommendResult {
    const buckets = this.rebucketByProbability(
      this.dedupeRecommendationItems([...result.rush, ...result.stable, ...result.safe, ...(result.bottom || [])]),
      userRank,
      keepBottom,
    );
    result.rush = this.limitItems(buckets.rush, limit);
    result.stable = this.limitItems(buckets.stable, limit);
    result.safe = this.limitItems(buckets.safe, limit);
    if (result.bottom) {
      result.bottom = this.limitItems(buckets.bottom, limit);
    }
    this.applyGenderFitEvidenceToResult(result, result.meta.gender);
    this.refreshRecommendMetaTotals(result);
    return result;
  }

  private buildRecallRanges(
    rank: number,
    mode: 'newGaokao' | 'traditional',
  ): {
    rushLow: number;
    rushHigh: number;
    stableLow: number;
    stableHigh: number;
    safeLow: number;
    safeHigh: number;
    bottomLow: number;
    bottomHigh: number;
  } {
    const safeRank = Math.max(1, Math.floor(rank));
    const rushLowFactor = mode === 'newGaokao' ? 0.65 : 0.7;
    const rushHighFactor = mode === 'newGaokao' ? 0.95 : 0.9;
    const stableHighFactor = mode === 'newGaokao' ? 1.15 : 1.2;
    const topRankExpansion =
      safeRank <= 5000
        ? {
          rushLow: 1,
          rushHighFloor: safeRank + 600,
          stableHighFloor: safeRank + 2500,
          safeHighFloor: safeRank + 16000,
          bottomHighFloor: safeRank + 35000,
        }
        : safeRank <= 10000
          ? {
            rushLow: Math.max(1, Math.floor(safeRank * 0.5)),
            rushHighFloor: safeRank + 300,
            stableHighFloor: safeRank + 1500,
            safeHighFloor: safeRank + 12000,
            bottomHighFloor: safeRank + 25000,
          }
          : safeRank <= 15000
            ? {
              rushLow: Math.max(1, Math.floor(safeRank * 0.45)),
              rushHighFloor: safeRank + 600,
              stableHighFloor: safeRank + 6000,
              safeHighFloor: safeRank + 30000,
              bottomHighFloor: safeRank + 60000,
            }
            : null;

    const rushLow = topRankExpansion?.rushLow ?? Math.max(1, Math.floor(safeRank * rushLowFactor));
    const rushHigh = Math.max(
      rushLow,
      Math.floor(safeRank * rushHighFactor),
      Math.min(100, safeRank + 100),
      topRankExpansion?.rushHighFloor ?? 0,
    );
    const stableLow = Math.max(rushHigh + 1, Math.floor(safeRank * rushHighFactor));
    const stableHigh = Math.max(
      stableLow,
      Math.floor(safeRank * stableHighFactor),
      Math.min(1000, safeRank + 1000),
      topRankExpansion?.stableHighFloor ?? 0,
    );
    const safeLow = Math.max(stableHigh + 1, Math.floor(safeRank * stableHighFactor));
    const safeHigh = Math.max(
      safeLow,
      Math.floor(safeRank * 2.0),
      Math.min(5000, safeRank + 5000),
      topRankExpansion?.safeHighFloor ?? 0,
    );
    const bottomLow = Math.max(safeHigh + 1, Math.floor(safeRank * 2.0));
    const bottomHigh = Math.max(
      bottomLow,
      Math.floor(safeRank * 3.0),
      Math.min(10000, safeRank + 10000),
      topRankExpansion?.bottomHighFloor ?? 0,
    );

    return {
      rushLow,
      rushHigh,
      stableLow,
      stableHigh,
      safeLow,
      safeHigh,
      bottomLow,
      bottomHigh,
    };
  }

  // ============================================================
  //  五步法推荐 - 辅助方法
  // ============================================================

  /**
   * Step1: 分数→位次转换
   * 查询 score_rank 一分一段表，如果无精确匹配则线性插值
   */
  private async scoreToRank(
    province: string,
    subjectType: string,
    score: number,
    preloadedYears?: { year: number }[],
    scoreRankSubjectType?: string,
  ): Promise<{ rank: number; year: number } | null> {
    const mappedType = scoreRankSubjectType ?? await this.resolveScoreRankSubjectType(province, subjectType);

    // 使用预加载的年份或查询
    const years = preloadedYears ?? await this.prisma.scoreRank.findMany({
      where: { province, subjectType: mappedType },
      select: { year: true },
      distinct: ['year'],
      orderBy: { year: 'desc' },
    });

    if (years.length === 0) {
      this.logger.warn(`score_rank 表无数据: ${province}, ${mappedType}`);
      return null;
    }

    const latestYear = years[0].year;

    // 查询该年份的所有数据，按分数降序（使用缓存）
    const dataCacheKey = `srdata_${province}_${mappedType}_${latestYear}`;
    let allRows = this.cacheGet(this.scoreRankDataCache, dataCacheKey);
    if (!allRows) {
      allRows = await this.prisma.scoreRank.findMany({
        where: { province, subjectType: mappedType, year: latestYear },
        orderBy: { score: 'desc' },
      });
      this.cacheSet(this.scoreRankDataCache, dataCacheKey, allRows);
    }

    if (allRows.length === 0) return null;

    // 精确匹配
    const exact = allRows.find(r => r.score === score);
    if (exact) {
      return { rank: exact.totalRank, year: latestYear };
    }

    // 线性插值: 在两个相邻分数之间插值
    const higher = allRows.find(r => r.score > score);
    const lower = [...allRows].reverse().find(r => r.score < score);

    if (!higher && lower) {
      // score 比所有记录都低，用最低分数的位次（加偏移）
      const lastRow = allRows[allRows.length - 1];
      return { rank: lastRow.totalRank + (lastRow.score - score), year: latestYear };
    }
    if (higher && !lower) {
      // score 比所有记录都高
      const firstRow = allRows[0];
      return { rank: Math.max(1, firstRow.totalRank - (score - firstRow.score)), year: latestYear };
    }
    if (higher && lower) {
      // 插值: 分数越高位次越小
      const rankDiff = lower.totalRank - higher.totalRank;
      const scoreDiff = lower.score - higher.score;
      const interpolatedRank = Math.round(
        higher.totalRank + ((higher.score - score) / scoreDiff) * rankDiff,
      );
      return { rank: Math.max(1, interpolatedRank), year: latestYear };
    }

    return null;
  }

  /**
   * 公开方法：分数转位次预览
   * 供前端实时预览推导位次使用
   */
  async scoreToRankPreview(
    province: string,
    subjectType: string,
    score: number,
  ): Promise<{ rank: number | null; year?: number }> {
    const result = await this.scoreToRank(province, subjectType, score);
    if (!result) {
      return { rank: null };
    }
    return { rank: result.rank, year: result.year };
  }

  /**
   * 科类映射: 理科→物理类，文科→历史类
   */
  private mapSubjectType(subjectType: string): string {
    if (subjectType === '理科') return '物理类';
    if (subjectType === '文科') return '历史类';
    return subjectType;
  }

  /**
   * 录取表科类归一化。
   * 一分一段表里可能出现“文科（不含艺文）/理科（不含艺理、体育）”，
   * 但录取分表通常仍使用“文科/理科”。
   */
  private normalizeAdmissionSubjectType(subjectType: string): string {
    if (subjectType.includes('文科')) return '文科';
    if (subjectType.includes('理科')) return '理科';
    return subjectType;
  }

  private async resolveScoreRankSubjectType(province: string, subjectType: string): Promise<string> {
    const exact = await this.prisma.scoreRank.findFirst({
      where: { province, subjectType },
      select: { id: true },
    });
    if (exact) return subjectType;

    const mappedType = this.mapSubjectType(subjectType);
    if (mappedType === subjectType) return subjectType;

    const mapped = await this.prisma.scoreRank.findFirst({
      where: { province, subjectType: mappedType },
      select: { id: true },
    });

    return mapped ? mappedType : subjectType;
  }

  /**
   * Step2: 等效位次计算
   * 用最新年份的位次找到对应分数，再在其他年份找该分数对应的位次
   */
  private async computeEquivalentRanks(
    province: string,
    subjectType: string,
    userRank: number,
    preloadedYears?: { year: number }[],
    scoreRankSubjectType?: string,
  ): Promise<{ equivalentRank: number; yearDetails: { year: number; rank: number }[] }> {
    const mappedType = scoreRankSubjectType ?? await this.resolveScoreRankSubjectType(province, subjectType);

    // 使用预加载的年份或查询
    const years = preloadedYears ?? await this.prisma.scoreRank.findMany({
      where: { province, subjectType: mappedType },
      select: { year: true },
      distinct: ['year'],
      orderBy: { year: 'desc' },
    });

    if (years.length <= 1) {
      // 只有一年数据，无法换算
      return {
        equivalentRank: userRank,
        yearDetails: years.length === 1 ? [{ year: years[0].year, rank: userRank }] : [],
      };
    }

    const latestYear = years[0].year;

    // Step 2a: 在最新年份，找 userRank 对应的分数
    // 找 totalRank <= userRank 的最高分数
    const rankToScoreRows = await this.prisma.$queryRaw<{ score: number; totalRank: number }[]>`
      SELECT score, totalRank
      FROM score_rank
      WHERE province = ${province}
        AND subjectType = ${mappedType}
        AND year = ${latestYear}
        AND totalRank <= ${userRank}
      ORDER BY totalRank DESC
      LIMIT 2
    `;

    if (rankToScoreRows.length === 0) {
      this.logger.warn(`无法在 ${latestYear} 年数据中找到位次 ${userRank} 对应的分数`);
      return { equivalentRank: userRank, yearDetails: [{ year: latestYear, rank: userRank }] };
    }

    // 线性插值求精确分数
    let userScore: number;
    if (rankToScoreRows.length === 1) {
      userScore = rankToScoreRows[0].score;
    } else {
      const [row1, row2] = rankToScoreRows;
      if (row1.totalRank === row2.totalRank) {
        userScore = row1.score;
      } else {
        const rankFraction = (userRank - row2.totalRank) / (row1.totalRank - row2.totalRank);
        userScore = Math.round(row2.score + rankFraction * (row1.score - row2.score));
      }
    }

    this.logger.log(`Step2: 位次 ${userRank} 在 ${latestYear} 年对应分数 ≈ ${userScore}`);

    // Step 2b: 在其他年份找该分数对应的位次（用插值）
    const yearDetails: { year: number; rank: number }[] = [{ year: latestYear, rank: userRank }];

    for (const y of years.slice(1)) {
      // 找该年份中 userScore 附近的两个分数点
      const bounds = await this.prisma.$queryRaw<{ score: number; totalRank: number }[]>`
        (SELECT score, totalRank FROM score_rank
         WHERE province = ${province} AND subjectType = ${mappedType}
           AND year = ${y.year} AND score >= ${userScore}
         ORDER BY score ASC LIMIT 1)
        UNION ALL
        (SELECT score, totalRank FROM score_rank
         WHERE province = ${province} AND subjectType = ${mappedType}
           AND year = ${y.year} AND score < ${userScore}
         ORDER BY score DESC LIMIT 1)
      `;

      if (bounds.length === 0) continue;

      let equivalentRank: number;
      if (bounds.length === 1) {
        equivalentRank = bounds[0].totalRank;
      } else {
        const [upper, lower] = bounds;
        if (upper.score === lower.score) {
          equivalentRank = upper.totalRank;
        } else {
          // 分数越高位次越小，插值
          const fraction = (upper.score - userScore) / (upper.score - lower.score);
          equivalentRank = Math.round(upper.totalRank + fraction * (lower.totalRank - upper.totalRank));
        }
      }

      yearDetails.push({ year: y.year, rank: equivalentRank });
    }

    // 多年平均等效位次
    const equivalentRank = Math.round(
      yearDetails.reduce((sum, d) => sum + d.rank, 0) / yearDetails.length,
    );

    this.logger.log(`Step2: 等效位次=${equivalentRank}, 各年详情: ${JSON.stringify(yearDetails)}`);

    return { equivalentRank, yearDetails };
  }

  /**
   * Step4: 按分数偏移分类冲稳保垫底
   */
  private classifyByScoreOffset<T extends { avgScore: number | null }>(
    userScore: number,
    items: T[],
    riskLevel: '冲' | '稳' | '保' | '垫底',
  ): { rush: T[]; stable: T[]; safe: T[]; bottom: T[] } {
    const rush: T[] = [];
    const stable: T[] = [];
    const safe: T[] = [];
    const bottom: T[] = [];

    for (const item of items) {
      const candidateScore = item.avgScore;
      if (candidateScore == null || candidateScore <= 0) {
        // 无分数数据，根据传入的 riskLevel 放入对应分组
        const target = riskLevel === '垫底' ? bottom : riskLevel === '保' ? safe : riskLevel === '稳' ? stable : rush;
        target.push(item);
        continue;
      }

      const diff = candidateScore - userScore;
      if (diff > 3 && diff <= 20) {
        rush.push(item);
      } else if (diff >= -5 && diff <= 3) {
        stable.push(item);
      } else if (diff >= -10 && diff < -5) {
        safe.push(item);
      } else if (diff >= -30 && diff < -10) {
        bottom.push(item);
      }
      // diff < -30 或 diff > 20 的不归入任何分类
    }

    return { rush, stable, safe, bottom };
  }

  // ============================================================
  //  generate – 多年平均位次推荐（自动检测新高考省份）
  // ============================================================

  async generate(
    province: string,
    subjectType: string,
    userRank: number,
    useHolland?: boolean,
    userId?: number,
    limit?: number,
    userScore?: number,
    userSubjects?: string[],
    scoreRange: number = 30,
    preferences?: UserPreferences,
    sortStrategy: 'rank' | 'employment' | 'comprehensive' = 'comprehensive',
    applicationLevel: ApplicationLevel = '本科',
    admissionCategory?: string,
    batchCategory?: string,
    gender?: string,
    physicalProfile?: PhysicalProfile,
    rawBatchName?: string,
  ): Promise<RecommendResult> {
    applicationLevel = this.normalizeApplicationLevel(applicationLevel);
    const effectiveAdmissionCategory = this.normalizeCategoryForTrack(admissionCategory, subjectType);
    const effectiveBatchCategory = this.normalizeRecommendationBatchCategory(batchCategory);
    const effectiveRawBatchName = this.normalizeRawBatchName(rawBatchName);
    const effectiveGender = this.normalizeRecommendationGender(gender);
    const effectivePhysicalProfile = this.normalizePhysicalProfile(physicalProfile);
    let effectiveUserSubjects = userSubjects?.length
      ? this.normalizeUserSubjects(userSubjects, subjectType)
      : [];
    limit = this.normalizeRecommendationRequestLimit(limit);
    const recallLimit = effectiveRawBatchName ? this.recallRecommendationLimit(limit, 5, 10000) : limit;
    const tTotal = Date.now();
    this.logger.log(
      `生成推荐: 省份=${province}, 报考类别=${effectiveAdmissionCategory}, 批次=${effectiveBatchCategory}, 省内批次=${effectiveRawBatchName || '未指定'}, 性别=${effectiveGender || '未提供'}, 科类=${subjectType}, 位次=${userRank}, 分数=${userScore ?? '未提供'}, 性格矫正=${useHolland ?? false}, 单区上限=${this.formatRecommendationLimit(limit)}`,
    );

    if (!this.isSubjectTypeAllowedForCategory(subjectType, effectiveAdmissionCategory)) {
      return this.buildEmptyRecommendResult(
        province,
        subjectType,
        effectiveAdmissionCategory,
        userRank,
        `${subjectType} 不属于 ${effectiveAdmissionCategory}，请重新选择报考类别和科类`,
      );
    }

    const isNewGaokao = await this.checkNewGaokaoProvince(province, subjectType);
    if (isNewGaokao && effectiveUserSubjects.length === 0) {
      effectiveUserSubjects = await this.resolveUserSubjectsFromProfile(userId, subjectType);
      if (effectiveUserSubjects.length > 0) {
        this.logger.log(`新高考选科从用户档案兜底: ${effectiveUserSubjects.join(',')}`);
      }
    }
    if (isNewGaokao && effectiveUserSubjects.length === 0) {
      return this.buildEmptyRecommendResult(
        province,
        subjectType,
        effectiveAdmissionCategory,
        userRank,
        '新高考推荐需要先保存选科信息，请补全选科后重新生成推荐',
      );
    }

    // ============ 五步法推荐流程 ============

    // 预查询年份列表（Step1 和 Step2 都需要），使用缓存避免重复查询
    const mappedType = await this.resolveScoreRankSubjectType(province, subjectType);
    const admissionSubjectType = this.normalizeAdmissionSubjectType(subjectType);
    const tPre = Date.now();
    const yearsCacheKey = `years_${province}_${mappedType}`;
    let availableYears = this.cacheGet(this.scoreRankYearsCache, yearsCacheKey);
    if (!availableYears) {
      availableYears = await this.prisma.scoreRank.findMany({
        where: { province, subjectType: mappedType },
        select: { year: true },
        distinct: ['year'],
        orderBy: { year: 'desc' },
      });
      this.cacheSet(this.scoreRankYearsCache, yearsCacheKey, availableYears);
      this.logger.log(`预查询年份列表(DB)耗时: ${Date.now() - tPre}ms, 共 ${availableYears.length} 年`);
    } else {
      this.logger.log(`预查询年份列表(缓存命中)耗时: ${Date.now() - tPre}ms, 共 ${availableYears.length} 年`);
    }

    // Step1: 分数→位次
    // 2026 分数不能直接套 2025 一分一段表；当用户提供位次时，推荐始终以用户位次为准。
    let effectiveRank = userRank;
    let rankWarning: string | undefined;
    if (userScore && userScore > 0) {
      const scoreToRankResult = await this.scoreToRank(province, subjectType, userScore, availableYears, mappedType);
      if (scoreToRankResult) {
        if (userRank && userRank > 0) {
          effectiveRank = userRank;
          const diff = Math.abs(scoreToRankResult.rank - userRank) / scoreToRankResult.rank;
          if (diff > 0.3) {
            rankWarning = `根据历史一分一段表，${userScore}分约对应${scoreToRankResult.rank}位；已按您填写的${userRank}位次推荐`;
            this.logger.warn(`Step1: ${rankWarning}`);
          }
          this.logger.log(`Step1: 使用用户提供的位次 ${userRank}（分数 ${userScore} 推导位次 ${scoreToRankResult.rank}，差异 ${(diff * 100).toFixed(1)}%）`);
        } else {
          // 仅提供分数，使用推导位次
          effectiveRank = scoreToRankResult.rank;
          this.logger.log(`Step1: 分数 ${userScore} → 位次 ${effectiveRank} (${scoreToRankResult.year}年)`);
        }
      } else if (!userRank || userRank <= 0) {
        this.logger.warn('Step1: 分数转位次失败，且未提供位次，无法使用五步法，回退到传统逻辑');
        if (isNewGaokao) {
          const fallbackResult = await this.generateByMajorGroup(province, subjectType, userRank, userScore, recallLimit, applicationLevel, effectiveAdmissionCategory, effectiveBatchCategory, effectiveGender, effectivePhysicalProfile);
          this.applyRawBatchNameFilterToResult(fallbackResult, effectiveRawBatchName);
          // 选科过滤
          if (effectiveUserSubjects.length > 0) {
            fallbackResult.rush = this.filterBySelectionRequirement(fallbackResult.rush, effectiveUserSubjects);
            fallbackResult.stable = this.filterBySelectionRequirement(fallbackResult.stable, effectiveUserSubjects);
            fallbackResult.safe = this.filterBySelectionRequirement(fallbackResult.safe, effectiveUserSubjects);
            fallbackResult.meta.totalRush = fallbackResult.rush.length;
            fallbackResult.meta.totalStable = fallbackResult.stable.length;
            fallbackResult.meta.totalSafe = fallbackResult.safe.length;
          }
          await this.applyPreferenceFiltersToResult(fallbackResult, preferences, province, 'FallbackPrefilter');
          return this.finalizeRecommendBuckets(fallbackResult, userRank, limit, false);
        }
        const fallbackTraditionalResult = await this.generateTraditional(province, subjectType, userRank, useHolland, userId, limit, applicationLevel, preferences, effectiveAdmissionCategory, effectiveBatchCategory, effectiveRawBatchName, effectiveGender, effectivePhysicalProfile, effectiveUserSubjects);
        this.applyRawBatchNameFilterToResult(fallbackTraditionalResult, effectiveRawBatchName);
        return fallbackTraditionalResult;
      } else {
        this.logger.warn(`Step1: 分数转位次失败，使用用户提供的位次 ${userRank}`);
      }
    }

    // Step2: 等效位次计算
    let equivalentRank = effectiveRank;
    let yearDetails: { year: number; rank: number }[] = [];
    try {
      const t2 = Date.now();
      const eqResult = await this.computeEquivalentRanks(province, subjectType, effectiveRank, availableYears, mappedType);
      equivalentRank = eqResult.equivalentRank;
      yearDetails = eqResult.yearDetails;
      this.logger.log(`Step2 耗时: ${Date.now() - t2}ms, 等效位次=${equivalentRank}, 跨年数据 ${yearDetails.length} 年`);
    } catch (e) {
      this.logger.warn(`Step2: 等效位次计算失败，使用原始位次: ${e}`);
    }

    // 检测是否为新高考省份（使用专业组模式）

    if (isNewGaokao) {
      this.logger.log(`检测到新高考省份 ${province}，使用专业组维度推荐（五步法）`);

      // Step3: 用当前年份位次查询候选池（宽范围）
      // 位次越小越难考，位次越大越容易考
      // 冲：位次比用户小（更难考）→ [0.2x, 0.95x]
      // 稳：位次接近用户或稍大（相似或稍易）→ [0.95x, 1.15x]
      // 保：位次明显比用户大（更容易）→ [1.15x, 2.0x]
      // 垫底：位次远大于用户（保底）→ [2.0x, 3.0x]
      const {
        rushLow,
        rushHigh,
        stableLow,
        stableHigh,
        safeLow,
        safeHigh,
        bottomLow,
        bottomHigh,
      } = this.buildRecallRanges(effectiveRank, 'newGaokao');

      this.logger.log(`查询范围: 冲[${rushLow}-${rushHigh}], 稳[${stableLow}-${stableHigh}], 保[${safeLow}-${safeHigh}], 垫底[${bottomLow}-${bottomHigh}]`);

      // Step3: use major-level candidates for all new-gaokao/group provinces.
      // The professional group index is only used later to enrich context.
      const t0 = Date.now();
      const [rushRaw, stableRaw, safeRaw, bottomRaw] = await Promise.all([
        this.queryGroupedAvg(province, subjectType, rushLow, rushHigh, recallLimit, applicationLevel, effectiveAdmissionCategory, effectiveBatchCategory, effectiveGender),
        this.queryGroupedAvg(province, subjectType, stableLow, stableHigh, recallLimit, applicationLevel, effectiveAdmissionCategory, effectiveBatchCategory, effectiveGender),
        this.queryGroupedAvg(province, subjectType, safeLow, safeHigh, recallLimit, applicationLevel, effectiveAdmissionCategory, effectiveBatchCategory, effectiveGender),
        this.queryGroupedAvg(province, subjectType, bottomLow, bottomHigh, recallLimit, applicationLevel, effectiveAdmissionCategory, effectiveBatchCategory, effectiveGender),
      ]);
      this.logger.log(`Step3 专业级候选池查询耗时: ${Date.now() - t0}ms, 冲${rushRaw.length}个, 稳${stableRaw.length}个, 保${safeRaw.length}个, 垫底${bottomRaw.length}个`);

      // Step4: enrich major-level rows, then attach group context without replacing major score/rank.
      const t1 = Date.now();
      const enrichedBuckets = await this.enrichAndMapBuckets(
        [
          { key: 'rush', riskLevel: '冲', rows: rushRaw },
          { key: 'stable', riskLevel: '稳', rows: stableRaw },
          { key: 'safe', riskLevel: '保', rows: safeRaw },
          { key: 'bottom', riskLevel: '垫底', rows: bottomRaw },
        ],
        recallLimit,
        effectiveRank,
        province,
        subjectType,
        effectiveBatchCategory,
        effectiveGender,
        applicationLevel,
      );
      let rushItems = enrichedBuckets.rush;
      let stableItems = enrichedBuckets.stable;
      let safeItems = enrichedBuckets.safe;
      let bottomItems = enrichedBuckets.bottom;

      const probabilityBuckets = this.rebucketByProbability(
        [...rushItems, ...stableItems, ...safeItems, ...bottomItems],
        effectiveRank,
        true,
      );
      rushItems = probabilityBuckets.rush;
      stableItems = probabilityBuckets.stable;
      safeItems = probabilityBuckets.safe;
      bottomItems = probabilityBuckets.bottom;

      this.logger.log(`Step4 专业级候选丰富耗时: ${Date.now() - t1}ms, 冲${rushItems.length}个, 稳${stableItems.length}个, 保${safeItems.length}个, 垫底${bottomItems.length}个`);

      let result: RecommendResult = {
        rush: this.limitItems(rushItems, recallLimit),
        stable: this.limitItems(stableItems, recallLimit),
        safe: this.limitItems(safeItems, recallLimit),
        bottom: this.limitItems(bottomItems, recallLimit),
        meta: {
          userRank: effectiveRank,
          rankWarning,
          province,
          admissionCategory: effectiveAdmissionCategory,
          applicationLevel,
          batchCategory: effectiveBatchCategory,
          rawBatchName: effectiveRawBatchName,
          gender: effectiveGender,
          subjectType,
          equivalentRank,
          yearDetails,
          rushRange: [rushLow, rushHigh] as [number, number],
          stableRange: [stableLow, stableHigh] as [number, number],
          safeRange: [safeLow, safeHigh] as [number, number],
          totalRush: rushItems.length,
          totalStable: stableItems.length,
          totalSafe: safeItems.length,
          totalBottom: bottomItems.length,
        },
      };
      this.applyRawBatchNameFilterToResult(result, effectiveRawBatchName);

      // Step5: 选科过滤
      if (effectiveUserSubjects.length > 0) {
        const beforeRush = result.rush.length;
        const beforeStable = result.stable.length;
        const beforeSafe = result.safe.length;
        result.rush = this.filterBySelectionRequirement(result.rush, effectiveUserSubjects);
        result.stable = this.filterBySelectionRequirement(result.stable, effectiveUserSubjects);
        result.safe = this.filterBySelectionRequirement(result.safe, effectiveUserSubjects);
        if (result.bottom) {
          result.bottom = this.filterBySelectionRequirement(result.bottom, effectiveUserSubjects);
        }
        result.meta.totalRush = result.rush.length;
        result.meta.totalStable = result.stable.length;
        result.meta.totalSafe = result.safe.length;
        if (result.meta.totalBottom !== undefined) {
          result.meta.totalBottom = result.bottom?.length ?? 0;
        }
        this.logger.log(
          `Step5: 选科过滤完成(${effectiveUserSubjects.join(',')}) 冲${beforeRush}→${result.rush.length}, 稳${beforeStable}→${result.stable.length}, 保${beforeSafe}→${result.safe.length}`,
        );
      }

      const beforePhysicalFilter = {
        rush: result.rush.length,
        stable: result.stable.length,
        safe: result.safe.length,
        bottom: result.bottom?.length ?? 0,
      };
      this.applyPhysicalProfileFilterToResult(result, effectivePhysicalProfile, effectiveGender);
      if (
        beforePhysicalFilter.rush !== result.rush.length ||
        beforePhysicalFilter.stable !== result.stable.length ||
        beforePhysicalFilter.safe !== result.safe.length ||
        beforePhysicalFilter.bottom !== (result.bottom?.length ?? 0)
      ) {
        this.logger.log(
          `Step5.5: 体检限制过滤完成 冲${beforePhysicalFilter.rush}→${result.rush.length}, 稳${beforePhysicalFilter.stable}→${result.stable.length}, 保${beforePhysicalFilter.safe}→${result.safe.length}, 垫底${beforePhysicalFilter.bottom}→${result.bottom?.length ?? 0}`,
        );
      }

      // Step6: 用户偏好筛选与排序
      const preferenceApplied = await this.applyPreferenceFiltersToResult(result, preferences, province, 'Step6');

      // Step7: 两层排序（主排序：院校优先/专业优先 → 次排序：性格推荐/就业优先/综合推荐）
      {
        // 查询霍兰德数据
        let hollandPreferences: Map<string, number> | undefined;
        let hollandCode: string | undefined;
        if (useHolland && userId) {
          const hollandResult = await this.prisma.hollandResult.findFirst({
            where: { userId },
            orderBy: { createdAt: 'desc' },
          });
          if (hollandResult) {
            const scores = hollandResult.scores as Record<string, number>;
            hollandCode = hollandResult.code;
            hollandPreferences = this.getHollandMajorPreferences(hollandCode, scores);
          }
        }

        // 查询专业薪资数据
        const allMajorNames = [...new Set([
          ...result.rush.map(i => i.majorName),
          ...result.stable.map(i => i.majorName),
          ...result.safe.map(i => i.majorName),
        ])];
        const salaryMap = await this.queryMajorSalaryMap(allMajorNames);

        // 先用三种模式排序（次排序）
        result.rush = this.sortByComprehensiveScore(result.rush, effectiveRank, hollandPreferences, hollandCode, salaryMap, sortStrategy);
        result.stable = this.sortByComprehensiveScore(result.stable, effectiveRank, hollandPreferences, hollandCode, salaryMap, sortStrategy);
        result.safe = this.sortByComprehensiveScore(result.safe, effectiveRank, hollandPreferences, hollandCode, salaryMap, sortStrategy);
        if (result.bottom) {
          result.bottom = this.sortByComprehensiveScore(result.bottom, effectiveRank, hollandPreferences, hollandCode, salaryMap, sortStrategy);
        }

        // 再用院校优先/专业优先做稳定排序（主排序）
        // 用 stableSort 保持相同院校/专业的相对顺序
        const effectivePriority = preferences?.priorityStrategy || '院校优先'; // 默认院校优先
        if (effectivePriority === '院校优先') {
          result.rush = this.stableSortByCollegeRank(result.rush);
          result.stable = this.stableSortByCollegeRank(result.stable);
          result.safe = this.stableSortByCollegeRank(result.safe);
          if (result.bottom) result.bottom = this.stableSortByCollegeRank(result.bottom);
          if (!preferenceApplied.includes('院校优先')) preferenceApplied.push('院校优先');
          this.logger.log(`Step7: 院校优先(主) + ${sortStrategy}(次) 排序完成`);
        } else if (effectivePriority === '专业优先') {
          if (!preferences?.targetMajors?.length) {
            result.rush = this.stableSortByMajorMatch(result.rush, preferences?.targetMajors);
            result.stable = this.stableSortByMajorMatch(result.stable, preferences?.targetMajors);
            result.safe = this.stableSortByMajorMatch(result.safe, preferences?.targetMajors);
            if (result.bottom) result.bottom = this.stableSortByMajorMatch(result.bottom, preferences?.targetMajors);
          }
          if (!preferenceApplied.includes('专业优先')) preferenceApplied.push('专业优先');
          this.logger.log(`Step7: 专业优先(主) + ${sortStrategy}(次) 排序完成`);
        }
      }

      this.finalizeRecommendBuckets(result, effectiveRank, limit, true);
      this.dedupeRecommendResult(result);

      this.logger.log(`推荐完成: 冲${result.rush.length}个, 稳${result.stable.length}个, 保${result.safe.length}个, 垫底${result.bottom?.length}个`);
      this.logger.log(`generate 总耗时(新高考): ${Date.now() - tTotal}ms`);

      return result;
    }

    // 传统模式（非新高考省份）
    this.logger.log(`传统模式推荐: ${province}`);

    // Step3: 用等效位次按冲/稳/保/垫底分段查询候选池
    const t3 = Date.now();
    const {
      rushLow,
      rushHigh,
      stableLow,
      stableHigh,
      safeLow,
      safeHigh,
      bottomLow,
      bottomHigh,
    } = this.buildRecallRanges(equivalentRank, 'traditional');

      const [rushRaw, stableRaw, safeRaw, bottomRaw] = await Promise.all([
      this.queryGroupedAvg(province, subjectType, rushLow, rushHigh, recallLimit, applicationLevel, effectiveAdmissionCategory, effectiveBatchCategory, effectiveGender),
      this.queryGroupedAvg(province, subjectType, stableLow, stableHigh, recallLimit, applicationLevel, effectiveAdmissionCategory, effectiveBatchCategory, effectiveGender),
      this.queryGroupedAvg(province, subjectType, safeLow, safeHigh, recallLimit, applicationLevel, effectiveAdmissionCategory, effectiveBatchCategory, effectiveGender),
      this.queryGroupedAvg(province, subjectType, bottomLow, bottomHigh, recallLimit, applicationLevel, effectiveAdmissionCategory, effectiveBatchCategory, effectiveGender),
    ]);
    this.logger.log(
      `Step3 查询候选池耗时: ${Date.now() - t3}ms, 冲${rushRaw.length}, 稳${stableRaw.length}, 保${safeRaw.length}, 垫底${bottomRaw.length}`,
    );

    // 丰富候选数据
    const t4 = Date.now();
    const enrichedBuckets = await this.enrichAndMapBuckets(
      [
        { key: 'rush', riskLevel: '冲', rows: rushRaw },
        { key: 'stable', riskLevel: '稳', rows: stableRaw },
        { key: 'safe', riskLevel: '保', rows: safeRaw },
        { key: 'bottom', riskLevel: '垫底', rows: bottomRaw },
      ],
      recallLimit,
      effectiveRank,
      province,
      subjectType,
      effectiveBatchCategory,
      effectiveGender,
      applicationLevel,
    );
    const {
      rush: rushCandidates,
      stable: stableCandidates,
      safe: safeCandidates,
      bottom: bottomCandidates,
    } = enrichedBuckets;
    const enrichedCandidates = [
      ...rushCandidates,
      ...stableCandidates,
      ...safeCandidates,
      ...bottomCandidates,
    ];
    this.logger.log(`Step4 丰富数据耗时: ${Date.now() - t4}ms`);

    // Step4: 分类
    let result: RecommendResult;
    if (this.shouldBucketByScore(userScore, userRank)) {
      const classified = this.classifyByScoreOffset(userScore as number, enrichedCandidates, '稳');
      result = {
        rush: this.limitItems(classified.rush, limit),
        stable: this.limitItems(classified.stable, limit),
        safe: this.limitItems(classified.safe, limit),
        bottom: this.limitItems(classified.bottom || [], limit),
        meta: {
          userRank: effectiveRank,
          rankWarning,
          province,
          admissionCategory: effectiveAdmissionCategory,
          applicationLevel,
          batchCategory: effectiveBatchCategory,
          rawBatchName: effectiveRawBatchName,
          gender: effectiveGender,
          subjectType,
          equivalentRank,
          yearDetails,
          rushRange: [rushLow, rushHigh] as [number, number],
          stableRange: [stableLow, stableHigh] as [number, number],
          safeRange: [safeLow, safeHigh] as [number, number],
          totalRush: classified.rush.length,
          totalStable: classified.stable.length,
          totalSafe: classified.safe.length,
          totalBottom: classified.bottom.length,
        },
      };
    } else {
      // 无用户分数，使用位次倍率分类
      result = {
        rush: rushCandidates,
        stable: stableCandidates,
        safe: safeCandidates,
        bottom: bottomCandidates,
        meta: {
          userRank: effectiveRank,
          rankWarning,
          province,
          admissionCategory: effectiveAdmissionCategory,
          applicationLevel,
          batchCategory: effectiveBatchCategory,
          rawBatchName: effectiveRawBatchName,
          gender: effectiveGender,
          subjectType,
          equivalentRank,
          yearDetails,
          rushRange: [rushLow, rushHigh],
          stableRange: [stableLow, stableHigh],
          safeRange: [safeLow, safeHigh],
          totalRush: rushCandidates.length,
          totalStable: stableCandidates.length,
          totalSafe: safeCandidates.length,
          totalBottom: bottomCandidates.length,
        },
      };
    }
    const traditionalBuckets = this.rebucketByProbability(
      [...result.rush, ...result.stable, ...result.safe, ...(result.bottom || [])],
      effectiveRank,
      true,
    );
    result.rush = this.limitItems(traditionalBuckets.rush, recallLimit);
    result.stable = this.limitItems(traditionalBuckets.stable, recallLimit);
    result.safe = this.limitItems(traditionalBuckets.safe, recallLimit);
    if (result.bottom) {
      result.bottom = this.limitItems(traditionalBuckets.bottom, recallLimit);
    }
    this.refreshRecommendMetaTotals(result);
    this.applyPhysicalProfileFilterToResult(result, effectivePhysicalProfile, effectiveGender);
    this.applyRawBatchNameFilterToResult(result, effectiveRawBatchName);

    if (effectiveUserSubjects.length > 0) {
      const before = {
        rush: result.rush.length,
        stable: result.stable.length,
        safe: result.safe.length,
        bottom: result.bottom?.length ?? 0,
      };
      this.applySelectionRequirementFilterToResult(result, effectiveUserSubjects);
      this.logger.log(
        `Step5: 选科过滤完成(${effectiveUserSubjects.join(',')}) 冲${before.rush}→${result.rush.length}, 稳${before.stable}→${result.stable.length}, 保${before.safe}→${result.safe.length}, 垫底${before.bottom}→${result.bottom?.length ?? 0}`,
      );
    }

    await this.applyPreferenceFiltersToResult(result, preferences, province, 'TraditionalPrefilter');

    // 如果启用霍兰德矫正，对结果进行排序
    if (useHolland && userId) {
      const hollandResult = await this.prisma.hollandResult.findFirst({
        where: { userId },
        orderBy: { createdAt: 'desc' },
      });

      if (hollandResult) {
        const scores = hollandResult.scores as Record<string, number>;
        const primaryCode = hollandResult.code;
        const majorPreferences = this.getHollandMajorPreferences(primaryCode, scores);
        result.rush = this.sortByHollandPreference(result.rush, majorPreferences, primaryCode);
        result.stable = this.sortByHollandPreference(result.stable, majorPreferences, primaryCode);
        result.safe = this.sortByHollandPreference(result.safe, majorPreferences, primaryCode);
        this.logger.log(`霍兰德矫正完成，已根据性格类型 ${primaryCode} 重新排序`);
      }
    }

    this.finalizeRecommendBuckets(result, effectiveRank, limit, true);
    this.dedupeRecommendResult(result);

    this.logger.log(`generate 总耗时(传统): ${Date.now() - tTotal}ms`);
    return result;
  }

  /**
   * 检测省份是否为新高考省份（有专业组数据）
   * 优先检查新的 major_groups 表，回退到 major_admission_scores 表
   */
  private async checkNewGaokaoProvince(province: string, subjectType?: string): Promise<boolean> {
    const admissionSubjectType = subjectType ? this.normalizeAdmissionSubjectType(subjectType) : undefined;
    const cacheKey = admissionSubjectType ? `${province}:${admissionSubjectType}` : province;
    const cached = this.cacheGet(this.newGaokaoCache, cacheKey);
    if (cached !== null) return cached;

    // 先检查新的专业组表
    const groupCount = await this.prisma.majorGroup.count({
      where: { province, ...(admissionSubjectType ? { subjectType: admissionSubjectType } : {}) },
    });
    if (groupCount > 0) {
      this.cacheSet(this.newGaokaoCache, cacheKey, true);
      return true;
    }

    // 回退到旧表检查。部分传统省份只有极少量专项计划带 majorGroup，
    // 不能因此切到专业组模式，否则普通录取数据会被整体排除。
    const legacyWhere = {
      province,
      ...(admissionSubjectType ? { subjectType: admissionSubjectType } : {}),
      minRank: { not: null },
    };
    const [legacyTotalCount, oldGroupCount] = await Promise.all([
      this.prisma.majorAdmissionScore.count({ where: legacyWhere }),
      this.prisma.majorAdmissionScore.count({
        where: {
          ...legacyWhere,
          majorGroup: { not: null },
          NOT: { majorGroup: '' },
        },
      }),
    ]);
    const groupCoverage = legacyTotalCount > 0 ? oldGroupCount / legacyTotalCount : 0;
    const isNew =
      oldGroupCount >= 100 ||
      (oldGroupCount >= 20 && groupCoverage >= 0.3);
    this.cacheSet(this.newGaokaoCache, cacheKey, isNew);
    return isNew;
  }

  /**
   * 传统模式推荐（原有逻辑）
   */
  private async generateTraditional(
    province: string,
    subjectType: string,
    userRank: number,
    useHolland?: boolean,
    userId?: number,
    limit?: number,
    applicationLevel: ApplicationLevel = '本科',
    preferences?: UserPreferences,
    admissionCategory?: string,
    batchCategory?: string,
    rawBatchName?: string,
    gender?: string,
    physicalProfile?: PhysicalProfile,
    userSubjects?: string[],
  ): Promise<RecommendResult> {
    applicationLevel = this.normalizeApplicationLevel(applicationLevel);
    const effectiveAdmissionCategory = this.normalizeCategoryForTrack(admissionCategory, subjectType);
    const effectiveBatchCategory = this.normalizeRecommendationBatchCategory(batchCategory);
    const effectiveRawBatchName = this.normalizeRawBatchName(rawBatchName);
    const effectiveGender = this.normalizeRecommendationGender(gender);
    const effectivePhysicalProfile = this.normalizePhysicalProfile(physicalProfile);
    limit = this.normalizeRecommendationRequestLimit(limit);
    const recallLimit = effectiveRawBatchName ? this.recallRecommendationLimit(limit, 5, 10000) : limit;
    // 位次保护：位次必须为正整数
    if (!userRank || userRank <= 0) {
      return this.buildEmptyRecommendResult(province, subjectType, effectiveAdmissionCategory, 0, '位次无效，请提供有效的位次或分数');
    }

    // 位次范围（数字越小位次越靠前）
    const {
      rushLow,
      rushHigh,
      stableLow,
      stableHigh,
      safeLow,
      safeHigh,
      bottomHigh,
    } = this.buildRecallRanges(userRank, 'traditional');

    // 并行查询三个分段
    const [rushRaw, stableRaw, safeRaw] = await Promise.all([
      this.queryGroupedAvg(province, subjectType, rushLow, rushHigh, recallLimit, applicationLevel, effectiveAdmissionCategory, effectiveBatchCategory, effectiveGender),
      this.queryGroupedAvg(province, subjectType, stableLow, stableHigh, recallLimit, applicationLevel, effectiveAdmissionCategory, effectiveBatchCategory, effectiveGender),
      this.queryGroupedAvg(province, subjectType, safeLow, safeHigh, recallLimit, applicationLevel, effectiveAdmissionCategory, effectiveBatchCategory, effectiveGender),
    ]);

    const enrichedBuckets = await this.enrichAndMapBuckets(
      [
        { key: 'rush', riskLevel: '冲', rows: rushRaw },
        { key: 'stable', riskLevel: '稳', rows: stableRaw },
        { key: 'safe', riskLevel: '保', rows: safeRaw },
      ],
      recallLimit,
      userRank,
      province,
      subjectType,
      effectiveBatchCategory,
      effectiveGender,
      applicationLevel,
    );
    let rush = enrichedBuckets.rush;
    let stable = enrichedBuckets.stable;
    let safe = enrichedBuckets.safe;

    // 如果启用霍兰德矫正，根据用户性格测试结果排序
    if (useHolland && userId) {
      this.logger.log(`启用霍兰德矫正，查询用户 ${userId} 的测试结果`);

      const hollandResult = await this.prisma.hollandResult.findFirst({
        where: { userId },
        orderBy: { createdAt: 'desc' },
      });

      if (hollandResult) {
        const scores = hollandResult.scores as Record<string, number>;
        const primaryCode = hollandResult.code;
        const threeCode = hollandResult.threeCode;

        this.logger.log(`霍兰德结果: 主导类型=${primaryCode}, 三字母=${threeCode}, 分数=${JSON.stringify(scores)}`);

        // 获取性格类型对应的专业类别偏好
        const majorPreferences = this.getHollandMajorPreferences(primaryCode, scores);

        this.logger.log(`专业偏好权重: ${JSON.stringify(Object.fromEntries(majorPreferences))}`);

        // 根据性格偏好对推荐结果重新排序（加权排序）
        rush = this.sortByHollandPreference(rush, majorPreferences, primaryCode);
        stable = this.sortByHollandPreference(stable, majorPreferences, primaryCode);
        safe = this.sortByHollandPreference(safe, majorPreferences, primaryCode);

        this.logger.log(`霍兰德矫正完成，已根据性格类型 ${primaryCode} 重新排序`);

        // 打印前3个rush项目的matchScore
        if (rush.length > 0) {
          this.logger.log(`Rush前3项matchScore: ${rush.slice(0, 3).map(i => `${i.collegeName}-${i.majorName}: ${i.matchScore}%`).join(', ')}`);
        }
      } else {
        this.logger.warn(`用户 ${userId} 未找到霍兰德测试结果`);
      }
    }

    const probabilityBuckets = this.rebucketByProbability([...rush, ...stable, ...safe], userRank, false);
    const result: RecommendResult = {
      rush: probabilityBuckets.rush,
      stable: probabilityBuckets.stable,
      safe: probabilityBuckets.safe,
      meta: {
        userRank,
        province,
        admissionCategory: effectiveAdmissionCategory,
        applicationLevel,
        batchCategory: effectiveBatchCategory,
        rawBatchName: effectiveRawBatchName,
        gender: effectiveGender,
        subjectType,
        rushRange: [rushLow, rushHigh],
        stableRange: [stableLow, stableHigh],
        safeRange: [safeLow, safeHigh],
        totalRush: probabilityBuckets.rush.length,
        totalStable: probabilityBuckets.stable.length,
        totalSafe: probabilityBuckets.safe.length,
        preferenceApplied: [],
      },
    };
    if (userSubjects && userSubjects.length > 0) {
      this.applySelectionRequirementFilterToResult(result, userSubjects);
    }
    this.applyPhysicalProfileFilterToResult(result, effectivePhysicalProfile, effectiveGender);
    this.applyRawBatchNameFilterToResult(result, effectiveRawBatchName);
    this.applyGenderFitEvidenceToResult(result, effectiveGender);
    await this.applyPreferenceFiltersToResult(result, preferences, province, 'LegacyTraditionalPrefilter');

    return result;
  }

  // ============================================================
  //  专业组维度推荐（新高考省份）
  // ============================================================

  /**
   * 生成专业组维度推荐结果
   */
  private async generateByMajorGroup(
    province: string,
    subjectType: string,
    userRank: number,
    userScore?: number,
    limit?: number,
    applicationLevel: ApplicationLevel = '本科',
    admissionCategory?: string,
    batchCategory?: string,
    gender?: string,
    physicalProfile?: PhysicalProfile,
  ): Promise<RecommendResult> {
    applicationLevel = this.normalizeApplicationLevel(applicationLevel);
    const effectiveAdmissionCategory = this.normalizeCategoryForTrack(admissionCategory, subjectType);
    const effectiveBatchCategory = this.normalizeRecommendationBatchCategory(batchCategory);
    const effectiveGender = this.normalizeRecommendationGender(gender);
    const effectivePhysicalProfile = this.normalizePhysicalProfile(physicalProfile);
    limit = this.normalizeRecommendationRequestLimit(limit);
    // 位次保护：位次必须为正整数
    if (!userRank || userRank <= 0) {
      return this.buildEmptyRecommendResult(province, subjectType, effectiveAdmissionCategory, 0, '位次无效，请提供有效的位次或分数');
    }

    // 位次范围（数字越小位次越靠前）
    const {
      rushLow,
      rushHigh,
      stableLow,
      stableHigh,
      safeLow,
      safeHigh,
      bottomHigh,
    } = this.buildRecallRanges(userRank, 'traditional');

    const [rushRaw, stableRaw, safeRaw] = await Promise.all([
      this.queryGroupedAvg(province, subjectType, rushLow, rushHigh, limit, applicationLevel, effectiveAdmissionCategory, effectiveBatchCategory, effectiveGender),
      this.queryGroupedAvg(province, subjectType, stableLow, stableHigh, limit, applicationLevel, effectiveAdmissionCategory, effectiveBatchCategory, effectiveGender),
      this.queryGroupedAvg(province, subjectType, safeLow, safeHigh, limit, applicationLevel, effectiveAdmissionCategory, effectiveBatchCategory, effectiveGender),
    ]);

    const enrichedBuckets = await this.enrichAndMapBuckets(
      [
        { key: 'rush', riskLevel: '冲', rows: rushRaw },
        { key: 'stable', riskLevel: '稳', rows: stableRaw },
        { key: 'safe', riskLevel: '保', rows: safeRaw },
      ],
      limit,
      userRank,
      province,
      subjectType,
      effectiveBatchCategory,
      effectiveGender,
      applicationLevel,
    );
    let rush = enrichedBuckets.rush;
    let stable = enrichedBuckets.stable;
    let safe = enrichedBuckets.safe;

    // 批量查询特色专业标记（by-college模式）
    try {
      const allByCollegeItems = [...rush, ...stable, ...safe];
      const bcCollegeIds = [...new Set(allByCollegeItems.map(i => i.collegeId).filter(Boolean))];
      if (bcCollegeIds.length > 0) {
        const specialMajorsBc = await this.prisma.collegeMajor.findMany({
          where: {
            collegeId: { in: bcCollegeIds as number[] },
            isSpecial: true,
          },
          include: { major: { select: { name: true } } },
        });
        const specialSetBc = new Set(
          specialMajorsBc.map(sm => `${sm.collegeId}|${sm.major.name}`)
        );
        for (const item of allByCollegeItems) {
          if (item.collegeId && item.majorName) {
            item.isSpecialMajor = specialSetBc.has(`${item.collegeId}|${item.majorName}`);
          }
        }
      }
    } catch (e) {
      // 静默失败
    }

    // Step4: 只有未提供用户位次时，才允许用分数偏移重新分类。
    // 用户填 2026 位次时，2025 一分一段表推导值只能作为参考。
    if (this.shouldBucketByScore(userScore, userRank)) {
      const allItems = [...rush, ...stable, ...safe];
      const classified = this.classifyByScoreOffset(userScore as number, allItems, '稳');
      rush = this.limitItems(classified.rush, limit);
      stable = this.limitItems(classified.stable, limit);
      safe = this.limitItems(classified.safe, limit);
    }

    // Step4.5: 根据上岸概率统一重分桶
    const probabilityBuckets = this.rebucketByProbability([...rush, ...stable, ...safe], userRank, false);
    rush = probabilityBuckets.rush;
    stable = probabilityBuckets.stable;
    safe = probabilityBuckets.safe;

    const result: RecommendResult = {
      rush,
      stable,
      safe,
      meta: {
        userRank,
        province,
        admissionCategory: effectiveAdmissionCategory,
        applicationLevel,
        batchCategory: effectiveBatchCategory,
        gender: effectiveGender,
        subjectType,
        rushRange: [rushLow, rushHigh],
        stableRange: [stableLow, stableHigh],
        safeRange: [safeLow, safeHigh],
        totalRush: rush.length,
        totalStable: stable.length,
        totalSafe: safe.length,
      },
    };
    this.applyPhysicalProfileFilterToResult(result, effectivePhysicalProfile, effectiveGender);
    this.applyGenderFitEvidenceToResult(result, effectiveGender);
    return result;
  }

  /**
   * 按专业组维度查询推荐数据
   * 优先从新的 major_groups 表查询，回退到 major_admission_scores 表
   */
  private async queryByMajorGroup(
    province: string,
    subjectType: string,
    lowRank: number,
    highRank: number,
    limit?: number,
    userScore?: number,
    scoreMultiplier?: { low: number; high: number },
    precomputedGroupCount?: number,
    applicationLevel: ApplicationLevel = '本科',
    admissionCategory?: string,
    batchCategory?: string,
    gender?: string,
  ): Promise<any[]> {
    applicationLevel = this.normalizeApplicationLevel(applicationLevel);
    const effectiveAdmissionCategory = this.normalizeCategoryForTrack(admissionCategory, subjectType);
    const effectiveBatchCategory = this.normalizeRecommendationBatchCategory(batchCategory);
    const effectiveGender = this.normalizeRecommendationGender(gender);
    limit = this.normalizeRecommendationLimit(limit);
    const admissionSubjectType = this.normalizeAdmissionSubjectType(subjectType);
    if (!this.isSubjectTypeAllowedForCategory(admissionSubjectType, effectiveAdmissionCategory)) return [];

    const precomputed = await this.queryPrecomputedMajorGroups(
      province,
      effectiveAdmissionCategory,
      admissionSubjectType,
      applicationLevel,
      lowRank,
      highRank,
      limit,
      effectiveBatchCategory,
      effectiveGender,
    );
    if (precomputed !== null) return precomputed;

    // 使用预计算的 count 避免重复查询；如果未提供则使用缓存
    let groupCount: number;
    if (precomputedGroupCount !== undefined) {
      groupCount = precomputedGroupCount;
    } else {
      const countCacheKey = `mg_count_${province}_${effectiveAdmissionCategory}_${admissionSubjectType}_${applicationLevel}_${effectiveBatchCategory}_${effectiveGender || ''}`;
      const cachedCount = this.cacheGet(this.majorGroupCountCache, countCacheKey);
      if (cachedCount !== null) {
        groupCount = cachedCount;
      } else {
        const batchConditions = this.buildBatchPrismaConditions(applicationLevel);
        const contextConditions = this.buildCandidateContextPrismaWhere(effectiveBatchCategory, effectiveGender);
        groupCount = await this.prisma.majorGroup.count({
          where: {
            province,
            subjectType: admissionSubjectType,
            ...((batchConditions.length || contextConditions.length) ? { AND: [...batchConditions, ...contextConditions] } : {}),
          },
        });
        this.cacheSet(this.majorGroupCountCache, countCacheKey, groupCount);
      }
    }

    if (groupCount > 0) {
      const rankedCountCacheKey = `mg_ranked_count_${province}_${effectiveAdmissionCategory}_${admissionSubjectType}_${applicationLevel}_${effectiveBatchCategory}_${effectiveGender || ''}`;
      let rankedGroupCount = this.cacheGet(this.majorGroupCountCache, rankedCountCacheKey);
      if (rankedGroupCount === null) {
        const batchConditions = this.buildBatchPrismaConditions(applicationLevel);
        const contextConditions = this.buildCandidateContextPrismaWhere(effectiveBatchCategory, effectiveGender);
        rankedGroupCount = await this.prisma.majorGroup.count({
          where: {
            province,
            subjectType: admissionSubjectType,
            minRank: { not: null },
            ...((batchConditions.length || contextConditions.length) ? { AND: [...batchConditions, ...contextConditions] } : {}),
          },
        });
        this.cacheSet(this.majorGroupCountCache, rankedCountCacheKey, rankedGroupCount);
      }

      if (rankedGroupCount > 0) {
        return this.queryFromMajorGroupTable(province, admissionSubjectType, lowRank, highRank, limit, userScore, scoreMultiplier, applicationLevel, effectiveAdmissionCategory, effectiveBatchCategory, effectiveGender);
      }

      this.logger.warn(
        `major_groups ${province}/${admissionSubjectType}/${applicationLevel} 只有招生计划或缺少位次，使用专业组预计算/旧录取表`,
      );
    }

    // 回退到旧表
    return this.queryFromLegacyTable(province, admissionSubjectType, lowRank, highRank, limit, applicationLevel, effectiveAdmissionCategory, effectiveBatchCategory, effectiveGender);
  }

  /**
   * 从新的 major_groups 表查询专业组推荐数据
   */
  private async queryFromMajorGroupTable(
    province: string,
    subjectType: string,
    lowRank: number,
    highRank: number,
    limit?: number,
    userScore?: number,
    scoreMultiplier?: { low: number; high: number },
    applicationLevel: ApplicationLevel = '本科',
    admissionCategory?: string,
    batchCategory?: string,
    gender?: string,
  ): Promise<any[]> {
    applicationLevel = this.normalizeApplicationLevel(applicationLevel);
    const admissionSubjectType = this.normalizeAdmissionSubjectType(subjectType);
    const effectiveAdmissionCategory = this.normalizeCategoryForTrack(admissionCategory, subjectType);
    const effectiveBatchCategory = this.normalizeRecommendationBatchCategory(batchCategory);
    const effectiveGender = this.normalizeRecommendationGender(gender);
    if (!this.isSubjectTypeAllowedForCategory(admissionSubjectType, effectiveAdmissionCategory)) return [];
    const batchConditions = this.buildBatchPrismaConditions(applicationLevel);
    const contextConditions = this.buildCandidateContextPrismaWhere(effectiveBatchCategory, effectiveGender);
    const combinedConditions = [...batchConditions, ...contextConditions];
    const t = Date.now();
    // Step 1: 查出 top N 个组（去重，取每组最优位次）
    const topGroups = await this.prisma.majorGroup.groupBy({
      by: ['collegeName', 'groupCode'],
      where: {
        province,
        subjectType: admissionSubjectType,
        minRank: { gte: lowRank, lte: highRank, not: null },
        ...(combinedConditions.length ? { AND: combinedConditions } : {}),
      },
      _min: { minRank: true },
      orderBy: { _min: { minRank: 'asc' } },
      take: this.recallRecommendationLimit(limit, 20),
    });

    // Step 2: 查出这些组的所有年份数据（用于计算上岸概率）
    let groups: any[] = [];
    if (topGroups.length > 0) {
      // 构建去重 key 集合，用于内存过滤
      const targetKeys = new Set(topGroups.map(g => `${g.collegeName}|${g.groupCode}`));
      const collegeNames = [...new Set(topGroups.map(g => g.collegeName))];
      const groupCodes = [...new Set(topGroups.map(g => g.groupCode))];

      // 用 collegeName IN 查询（比 OR 拼接更高效可靠）
      // 分批查询，每批100个院校
      const COLLEGE_BATCH = 100;
      for (let i = 0; i < collegeNames.length; i += COLLEGE_BATCH) {
        const batch = collegeNames.slice(i, i + COLLEGE_BATCH);
        const batchResults = await this.prisma.majorGroup.findMany({
          where: {
            province,
            subjectType: admissionSubjectType,
            collegeName: { in: batch },
            groupCode: { in: groupCodes },
            ...(combinedConditions.length ? { AND: combinedConditions } : {}),
          },
          select: {
            collegeName: true,
            groupCode: true,
            groupName: true,
            selectionRequirement: true,
            subjectType: true,
            batch: true,
            rawBatchName: true,
            batchCategory: true,
            genderRequirement: true,
            minScore: true,
            minRank: true,
            avgScore: true,
            year: true,
            majors: { select: { majorName: true } },
          },
        });
        groups.push(...this.filterByApplicationLevelBatch(batchResults, applicationLevel));
      }

      // 内存过滤：只保留 Step1 中的 top groups
      groups = groups.filter(g => targetKeys.has(`${g.collegeName}|${g.groupCode}`));

      // 按 collegeName+groupCode 分组，保留所有年份
      const grouped = new Map<string, any[]>();
      for (const g of groups) {
        const key = `${g.collegeName}|${g.groupCode}`;
        if (!grouped.has(key)) grouped.set(key, []);
        grouped.get(key)!.push(g);
      }

      // 对每组计算多年统计，取最优年份作为主记录
      groups = Array.from(grouped.values()).map(groupRows => {
        groupRows.sort((a, b) => (a.minRank || 999999) - (b.minRank || 999999));
        const best = groupRows[0];
        const majorNames = [...new Set(groupRows.flatMap(row =>
          Array.isArray(row.majors)
            ? row.majors.map((m: { majorName: string }) => m.majorName).filter(Boolean)
            : [],
        ))];
        // 按年份排序（降序），保留年份和位次的对应关系
        const yearSorted = [...groupRows].sort((a, b) => (b.year || 0) - (a.year || 0));
        const yearData = yearSorted
          .filter(r => r.minRank && r.minRank > 0 && r.year)
          .map(r => ({ year: r.year, minRank: r.minRank as number }));
        const ranks = groupRows.map(r => r.minRank).filter(r => r && r > 0) as number[];
        return {
          ...best,
          _majorNames: majorNames,
          _allRanks: ranks,  // 多年位次数据（按位次排序，用于兼容旧逻辑）
          _yearData: yearData,  // 多年位次数据（按时间排序，用于概率计算）
          _yearCount: groupRows.length,
        };
      });

      // 按最优位次排序
      groups.sort((a, b) => (a.minRank || 999999) - (b.minRank || 999999));
    }

    // 如果位次数据为空，尝试用分数查询
    if (groups.length === 0 && userScore && scoreMultiplier) {
      const scoreLow = Math.floor(userScore * scoreMultiplier.low)
      const scoreHigh = Math.floor(userScore * scoreMultiplier.high)

      // Step 1 (score fallback): 查出 top N 个组（去重）
      const topGroupsByScore = await this.prisma.majorGroup.groupBy({
        by: ['collegeName', 'groupCode'],
        where: {
          province,
          subjectType: admissionSubjectType,
          minScore: { gte: scoreLow, lte: scoreHigh, not: null },
          ...(combinedConditions.length ? { AND: combinedConditions } : {}),
        },
      _max: { minScore: true },
      orderBy: { _max: { minScore: 'desc' } },
        take: this.recallRecommendationLimit(limit, 20),
      });

      if (topGroupsByScore.length > 0) {
        const targetKeys = new Set(topGroupsByScore.map(g => `${g.collegeName}|${g.groupCode}`));
        const collegeNames = [...new Set(topGroupsByScore.map(g => g.collegeName))];
        const groupCodes = [...new Set(topGroupsByScore.map(g => g.groupCode))];

        // 用 collegeName IN 查询
        const COLLEGE_BATCH = 100;
        for (let i = 0; i < collegeNames.length; i += COLLEGE_BATCH) {
          const batch = collegeNames.slice(i, i + COLLEGE_BATCH);
          const batchResults = await this.prisma.majorGroup.findMany({
            where: {
              province,
              subjectType: admissionSubjectType,
              collegeName: { in: batch },
              groupCode: { in: groupCodes },
              ...(combinedConditions.length ? { AND: combinedConditions } : {}),
            },
            select: {
              collegeName: true,
              groupCode: true,
              groupName: true,
              selectionRequirement: true,
              subjectType: true,
              batch: true,
              rawBatchName: true,
              batchCategory: true,
              genderRequirement: true,
              minScore: true,
              minRank: true,
              avgScore: true,
              year: true,
              majors: { select: { majorName: true } },
            },
          });
          groups.push(...this.filterByApplicationLevelBatch(batchResults, applicationLevel));
        }

        // 内存过滤：只保留 Step1 中的 top groups
        groups = groups.filter(g => targetKeys.has(`${g.collegeName}|${g.groupCode}`));

        // 按 collegeName+groupCode 分组，保留所有年份
        const grouped = new Map<string, any[]>();
        for (const g of groups) {
          const key = `${g.collegeName}|${g.groupCode}`;
          if (!grouped.has(key)) grouped.set(key, []);
          grouped.get(key)!.push(g);
        }

        // 对每组计算多年统计，取最优年份作为主记录
        groups = Array.from(grouped.values()).map(groupRows => {
          groupRows.sort((a, b) => (a.minRank || 999999) - (b.minRank || 999999));
          const best = groupRows[0];
          const majorNames = [...new Set(groupRows.flatMap(row =>
            Array.isArray(row.majors)
              ? row.majors.map((m: { majorName: string }) => m.majorName).filter(Boolean)
              : [],
          ))];
          // 按年份排序（降序），保留年份和位次的对应关系
          const yearSorted = [...groupRows].sort((a, b) => (b.year || 0) - (a.year || 0));
          const yearData = yearSorted
            .filter(r => r.minRank && r.minRank > 0 && r.year)
            .map(r => ({ year: r.year, minRank: r.minRank as number }));
          const ranks = groupRows.map(r => r.minRank).filter(r => r && r > 0) as number[];
          return {
            ...best,
            _majorNames: majorNames,
            _allRanks: ranks,
            _yearData: yearData,
            _yearCount: groupRows.length,
          };
        });

        // 按最优分数排序
        groups.sort((a, b) => (b.minScore || 0) - (a.minScore || 0));
      }
    }
    this.logger.log(`queryFromMajorGroupTable 耗时: ${Date.now() - t}ms, 范围[${lowRank}-${highRank}], 返回 ${groups.length} 条`);

    const result = groups.map(g => {
      const yearData = normalizeAdmissionReferenceYearData(g._yearData || []);
      return {
        collegeName: g.collegeName,
        majorGroup: g.groupCode,
        groupDisplayName: g.groupName || `第${g.groupCode}组`,
        avgRank: this.calculateWeightedReferenceRank(g.minRank || 0, yearData),
        avgScore: g.minScore ?? null,
        latestYear: latestAdmissionReferenceYear(yearData, Number(g.year)),
        majorCount: Array.isArray(g._majorNames) ? g._majorNames.length : g.majors.length,
        majorList: (Array.isArray(g._majorNames) ? g._majorNames : g.majors.map((m: any) => m.majorName)).join('、'),
        selectionRequirement: g.selectionRequirement,
        subjectType: g.subjectType,
        rawBatchName: g.rawBatchName || g.batch || null,
        batchCategory: g.batchCategory ?? null,
        genderRequirement: g.genderRequirement ?? null,
        _majorNames: Array.isArray(g._majorNames) ? g._majorNames : g.majors.map((m: any) => m.majorName),
        _allRanks: g._allRanks || [],
        _yearData: yearData,
        _yearCount: g._yearCount || 1,
      };
    });

    return result;
  }

  /**
   * 从旧的 major_admission_scores 表查询（兼容旧数据）
   * 使用 Prisma ORM 代替 raw SQL 以避免语法问题
   */
  private async queryFromLegacyTable(
    province: string,
    subjectType: string,
    lowRank: number,
    highRank: number,
    limit?: number,
    applicationLevel: ApplicationLevel = '本科',
    admissionCategory?: string,
    batchCategory?: string,
    gender?: string,
  ): Promise<any[]> {
    applicationLevel = this.normalizeApplicationLevel(applicationLevel);
    const admissionSubjectType = this.normalizeAdmissionSubjectType(subjectType);
    const effectiveAdmissionCategory = this.normalizeCategoryForTrack(admissionCategory, subjectType);
    const effectiveBatchCategory = this.normalizeRecommendationBatchCategory(batchCategory);
    const effectiveGender = this.normalizeRecommendationGender(gender);
    if (!this.isSubjectTypeAllowedForCategory(admissionSubjectType, effectiveAdmissionCategory)) return [];
    const contextConditions = this.buildCandidateContextPrismaWhere(effectiveBatchCategory, effectiveGender);
    const contextSqlCondition = this.buildCandidateContextSqlCondition('', effectiveBatchCategory, effectiveGender);
    const t = Date.now();
    // 查询符合条件的记录，按院校+专业组分组
    // 排除专科批次数据（专科批次的位次/分数体系与本科不同，混在一起会导致推荐错误）
    // 不限制年份，因为五步法已通过等效位次做了跨年份归一化
    const records = await this.prisma.majorAdmissionScore.findMany({
      where: {
        province,
        subjectType: admissionSubjectType,
        majorGroup: { not: null },
        minRank: { gte: lowRank, lte: highRank, not: null },
        ...(contextConditions.length ? { AND: contextConditions } : {}),
      },
      select: {
        collegeName: true,
        majorGroup: true,
        minRank: true,
        minScore: true,
        majorName: true,
        year: true,
        batch: true,
        rawBatchName: true,
        batchCategory: true,
        genderRequirement: true,
      },
      orderBy: { minRank: 'asc' },
      take: this.recallRecommendationLimit(limit, 50, 1000),
    });
    const filteredRecords = this.filterByApplicationLevelBatch(records, applicationLevel)
      .filter((record) => !(applicationLevel === '本科' && record.majorGroup?.startsWith('（Z')));
    const limitedRecords = this.limitItems(filteredRecords, this.scaledRecommendationLimit(limit, 3));
    this.logger.log(`queryFromLegacyTable DB查询耗时: ${Date.now() - t}ms, 范围[${lowRank}-${highRank}], 返回 ${limitedRecords.length}/${records.length} 条`);

    // 按院校+专业组分组，同时记录每年的最低位次
    const groupMap = new Map<string, {
      collegeName: string;
      majorGroup: string;
      avgRank: number;
      avgScore: number | null;
      latestYear: number;
      majorCount: number;
      majorList: string[];
      rawBatchName: string | null;
      batchCategory: string | null;
      genderRequirement: string | null;
      yearRanks: Map<number, number>; // 每年的最低位次
      majorYearRanks: Map<string, Map<number, { minRank: number; minScore: number | null }>>;
    }>();

    const recordMajorYearRank = (
      target: Map<string, Map<number, { minRank: number; minScore: number | null }>>,
      majorName: string | null,
      year: number,
      minRank: number | null,
      minScore: number | null,
    ) => {
      if (!majorName || !year || !minRank || minRank <= 0) return;

      if (!target.has(majorName)) {
        target.set(majorName, new Map());
      }

      const yearMap = target.get(majorName)!;
      const existing = yearMap.get(year);
      if (!existing || minRank < existing.minRank) {
        yearMap.set(year, { minRank, minScore });
      }
    };

    for (const record of limitedRecords) {
      if (!record.majorGroup) continue;
      const key = `${record.collegeName}|${record.majorGroup}`;
      const existing = groupMap.get(key);

      if (!existing) {
        const yearRanks = new Map<number, number>();
        if (record.minRank && record.year) yearRanks.set(record.year, record.minRank);
        const majorYearRanks = new Map<string, Map<number, { minRank: number; minScore: number | null }>>();
        recordMajorYearRank(majorYearRanks, record.majorName, record.year, record.minRank, record.minScore);
        groupMap.set(key, {
          collegeName: record.collegeName,
          majorGroup: record.majorGroup,
          avgRank: record.minRank || 0,
          avgScore: record.minScore ?? null,
          latestYear: record.year,
          majorCount: 1,
          majorList: record.majorName ? [record.majorName] : [],
          rawBatchName: record.rawBatchName || record.batch || null,
          batchCategory: record.batchCategory ?? null,
          genderRequirement: record.genderRequirement ?? null,
          yearRanks,
          majorYearRanks,
        });
      } else {
        // 更新为更小的位次（更难考的）
        if (record.minRank && record.minRank < existing.avgRank) {
          existing.avgRank = record.minRank;
          existing.avgScore = record.minScore ?? existing.avgScore;
          existing.rawBatchName = record.rawBatchName || record.batch || existing.rawBatchName;
          existing.batchCategory = record.batchCategory ?? existing.batchCategory;
          existing.genderRequirement = record.genderRequirement ?? existing.genderRequirement;
        }
        // 更新年份为最新
        if (record.year > existing.latestYear) {
          existing.latestYear = record.year;
        }
        // 记录每年的最低位次
        if (record.minRank && record.year) {
          const existingRank = existing.yearRanks.get(record.year);
          if (!existingRank || record.minRank < existingRank) {
            existing.yearRanks.set(record.year, record.minRank);
          }
        }
        // 添加专业
        if (record.majorName && !existing.majorList.includes(record.majorName)) {
          existing.majorList.push(record.majorName);
          existing.majorCount = existing.majorList.length;
        }
        recordMajorYearRank(existing.majorYearRanks, record.majorName, record.year, record.minRank, record.minScore);
      }
    }

    // 候选召回只按当前风险区间取样；命中专业组后，再补齐该组全量专业/年份数据用于最终展示和概率计算。
    const targetKeys = new Set(groupMap.keys());
    if (targetKeys.size > 0) {
      const targetGroupPairs = Array.from(groupMap.values())
        .map((g) => ({ collegeName: g.collegeName, majorGroup: g.majorGroup }))
        .filter((g) => g.collegeName && g.majorGroup);
      const fullGroupRecords: Array<{
        collegeName: string;
        majorGroup: string | null;
        minRank: number | null;
        minScore: number | null;
        majorName: string | null;
        year: number;
        batch: string | null;
        rawBatchName: string | null;
        batchCategory: string | null;
        genderRequirement: string | null;
      }> = [];
      const GROUP_PAIR_BATCH_SIZE = 80;
      for (let i = 0; i < targetGroupPairs.length; i += GROUP_PAIR_BATCH_SIZE) {
        const batch = targetGroupPairs.slice(i, i + GROUP_PAIR_BATCH_SIZE);
        const pairConditions = batch.map(() => '(collegeName = ? AND majorGroup = ?)').join(' OR ');
        const rows = await this.prisma.$queryRawUnsafe<typeof fullGroupRecords>(
          `
            SELECT collegeName, majorGroup, minRank, minScore, majorName, year, batch, rawBatchName, batchCategory, genderRequirement
            FROM major_admission_scores
            WHERE (${pairConditions})
              AND province = ?
              AND subjectType = ?
              AND majorGroup IS NOT NULL
              AND minRank IS NOT NULL
              ${this.buildBatchSqlCondition(applicationLevel)}
              ${contextSqlCondition.sql}
          `,
          ...batch.flatMap((g) => [g.collegeName, g.majorGroup]),
          province,
          admissionSubjectType,
          ...contextSqlCondition.params,
        );
        fullGroupRecords.push(...rows);
      }

      for (const record of this.filterByApplicationLevelBatch(fullGroupRecords, applicationLevel)) {
        if (!record.majorGroup) continue;
        if (applicationLevel === '本科' && record.majorGroup.startsWith('（Z')) continue;
        const key = `${record.collegeName}|${record.majorGroup}`;
        if (!targetKeys.has(key)) continue;

        const existing = groupMap.get(key)!;
        if (record.minRank && record.year) {
          const existingRank = existing.yearRanks.get(record.year);
          if (!existingRank || record.minRank < existingRank) {
            existing.yearRanks.set(record.year, record.minRank);
          }
        }
        if (record.majorName && !existing.majorList.includes(record.majorName)) {
          existing.majorList.push(record.majorName);
          existing.majorCount = existing.majorList.length;
        }
        recordMajorYearRank(existing.majorYearRanks, record.majorName, record.year, record.minRank, record.minScore);
      }
    }

    // 转换为返回格式，包含多年位次数据
    const result = Array.from(groupMap.values())
      .map(g => {
        // 按年份降序排列，保留年份和位次的对应关系
        const yearData = normalizeAdmissionReferenceYearData(
          Array.from(g.yearRanks.entries())
            .filter(([_, rank]) => rank > 0)
            .map(([year, minRank]) => ({ year, minRank })),
        );
        const allRanks = yearData.map(d => d.minRank);
        const majorYearData = Object.fromEntries(
          Array.from(g.majorYearRanks.entries()).map(([majorName, rankByYear]) => [
            majorName,
            Array.from(rankByYear.entries())
              .sort(([a], [b]) => b - a)
              .map(([year, data]) => ({
                year,
                minRank: data.minRank,
                minScore: data.minScore ?? undefined,
              })),
          ]),
        );
        return {
          collegeName: g.collegeName,
          majorGroup: g.majorGroup,
          avgRank: this.calculateWeightedReferenceRank(g.avgRank, yearData),
          avgScore: g.avgScore,
          latestYear: latestAdmissionReferenceYear(yearData, Number(g.latestYear)),
          majorCount: g.majorCount,
          majorList: g.majorList.join('、'),
          groupDisplayName: `${g.majorGroup}组（含${g.majorCount}个专业）`,
          rawBatchName: g.rawBatchName,
          batchCategory: g.batchCategory,
          genderRequirement: g.genderRequirement,
          _allRanks: allRanks,
          _yearData: yearData,
          _majorYearData: majorYearData,
          _yearCount: yearData.length,
        };
      })
      .sort((a, b) => a.avgRank - b.avgRank);
    return this.limitItems(result, limit);
  }

  /**
   * 优先读取专业组预计算候选表。返回 null 表示未覆盖，需要回退旧表实时聚合。
   */
  private async queryPrecomputedMajorGroups(
    province: string,
    admissionCategory: AdmissionCategory,
    admissionSubjectType: string,
    applicationLevel: ApplicationLevel,
    rankLow: number,
    rankHigh: number,
    limit?: number,
    batchCategory?: string,
    gender?: string,
  ): Promise<any[] | null> {
    limit = this.normalizeRecommendationLimit(limit);
    const effectiveBatchCategory = this.normalizeRecommendationBatchCategory(batchCategory);
    const effectiveGender = this.normalizeRecommendationGender(gender);
    const contextCondition = this.buildCandidateContextSqlCondition('', effectiveBatchCategory, effectiveGender, true);
    const t = Date.now();
    try {
      const rows = await this.prisma.$queryRawUnsafe(
        `
          SELECT
            collegeName,
            majorGroup,
            groupDisplayName,
            rawBatchName,
            selectionRequirement,
            sourceCollegeCode AS collegeCode,
            sourceMajorGroupCode AS majorGroupCode,
            planCount,
            avgRank,
            avgScore,
            strictestRank,
            yearData,
            yearCount,
            latestYear: latestAdmissionReferenceYear(yearData, latestYear),
            majorList,
            majorRemarkData,
            majorCount,
            tipDataVersion,
            admissionRemark,
            advisoryNote,
            heightRequirement,
            colorVisionRequirement,
            physicalExamTip,
            batchCategory,
            genderRequirement
          FROM recommendation_major_group_index
          WHERE province = ?
            AND admissionCategory = ?
            AND subjectType = ?
            AND applicationLevel = ?
            ${contextCondition.sql}
            AND avgRank >= ?
            AND avgRank <= ?
          ORDER BY avgRank ASC
          ${this.recommendationLimitSql(limit)}
        `,
        province,
        admissionCategory,
        admissionSubjectType,
        applicationLevel,
        ...contextCondition.params,
        rankLow,
        rankHigh,
        ...this.recommendationLimitParams(limit),
      ) as unknown as MajorGroupIndexRow[];

      if (rows.length > 0) {
        const result = rows.map((row) => {
          const avgRank = Math.max(1, Math.round(Number(row.avgRank)));
          const rawLatestYear = Number(row.latestYear) || new Date().getFullYear();
          const yearData = this.parseGroupedYearData(row as any, avgRank, rawLatestYear);
          const latestYear = latestAdmissionReferenceYear(yearData, rawLatestYear);
          const majorNames = this.extractMajorNamesFromGroup(row);
          const weightedRank = this.calculateWeightedReferenceRank(avgRank, yearData);
          return {
            collegeName: row.collegeName,
            majorGroup: row.majorGroup,
            groupDisplayName: row.groupDisplayName || `${row.majorGroup}组（含${majorNames.length}个专业）`,
            avgRank: weightedRank,
            avgScore: nullableNumber(row.avgScore),
            latestYear,
            majorCount: Number(row.majorCount ?? majorNames.length),
            majorList: majorNames.join('、'),
            majorRemarkData: row.majorRemarkData ?? null,
            rawBatchName: row.rawBatchName ?? null,
            selectionRequirement: row.selectionRequirement ?? null,
            batchCategory: row.batchCategory ?? null,
            genderRequirement: row.genderRequirement ?? null,
            tipDataVersion: Number(row.tipDataVersion ?? 0),
            admissionRemark: row.admissionRemark ?? null,
            advisoryNote: row.advisoryNote ?? null,
            heightRequirement: row.heightRequirement ?? null,
            colorVisionRequirement: row.colorVisionRequirement ?? null,
            physicalExamTip: row.physicalExamTip ?? null,
            _majorNames: majorNames,
            _allRanks: yearData.map((item) => item.minRank),
            _yearData: yearData,
            _yearCount: Number(row.yearCount ?? yearData.length) || yearData.length || 1,
          };
        });
        this.logger.log(
          `queryFromLegacyTable(precomputed-major-group) 耗时: ${Date.now() - t}ms, 范围[${rankLow}-${rankHigh}], 返回 ${result.length} 条`,
        );
        return result;
      }

      const coverage = await this.prisma.$queryRawUnsafe(
        `
          SELECT 1 AS ok
          FROM recommendation_major_group_index_coverage
          WHERE province = ?
            AND admissionCategory = ?
            AND subjectType = ?
            AND applicationLevel = ?
            ${contextCondition.sql}
          LIMIT 1
        `,
        province,
        admissionCategory,
        admissionSubjectType,
        applicationLevel,
        ...contextCondition.params,
      ) as unknown as Array<{ ok: number }>;

      if (coverage.length > 0) {
        this.logger.log(
          `queryFromLegacyTable(precomputed-major-group) 耗时: ${Date.now() - t}ms, 范围[${rankLow}-${rankHigh}], 返回 0 条`,
        );
        return [];
      }

      this.logger.warn(
        `recommendation_major_group_index 未覆盖 ${province}/${admissionCategory}/${admissionSubjectType}/${applicationLevel}，回退旧表专业组聚合`,
      );
      return null;
    } catch (error: any) {
      const message = String(error?.message || error);
      if (
        error?.code === 'P2010' ||
        error?.code === 'ER_NO_SUCH_TABLE' ||
        message.includes("doesn't exist") ||
        message.includes('recommendation_major_group_index')
      ) {
        this.logger.warn('recommendation_major_group_index 不可用，回退旧表专业组聚合');
        return null;
      }
      throw error;
    }
  }

  /**
   * 丰富专业组数据：补充院校信息和专业列表
   */
  private async enrichMajorGroups(
    groups: any[],
    riskLevel: '冲' | '稳' | '保' | '垫底',
    applicationLevel: ApplicationLevel = '本科',
    batchCategory?: string,
    gender?: string,
  ): Promise<MajorGroupItem[]> {
    if (groups.length === 0) return [];

    // 收集去重的院校名
    const collegeNames = [...new Set(groups.map((g) => g.collegeName))];
    const collegeMap = await this.queryCollegeMap(collegeNames);

    // 批量查询每个专业组包含的专业
    const majorGroupMap = await this.queryMajorGroupMajors(
      groups.map((g) => ({ collegeName: g.collegeName, majorGroup: g.majorGroup })),
      undefined,
      undefined,
      applicationLevel,
      batchCategory,
      gender,
    );

    return groups.map((group) => {
      const c = collegeMap.get(group.collegeName);
      const majorNames = majorGroupMap.get(`${group.collegeName}|${group.majorGroup}`) || [];
      const avgRank = Math.round(Number(group.avgRank));
      const rawLatestYear = Number(group.latestYear) || new Date().getFullYear();
      const yearData = this.parseGroupedYearData(group as any, avgRank, rawLatestYear);

      return {
        collegeName: group.collegeName,
        collegeCity: c?.city ?? undefined,
        collegeLevel: c?.level ?? undefined,
        collegeNature: c?.nature ?? undefined,
        is985: c?.is985 ?? false,
        is211: c?.is211 ?? false,
        isDoubleFirstClass: c?.isDoubleFirstClass ?? false,
        majorGroup: group.majorGroup,
        majorGroupName: group.groupDisplayName || group.groupName || undefined,
        selectionRequirement: group.selectionRequirement ?? null,
        avgRank,
        avgScore: nullableRoundedNumber(group.avgScore),
        yearCount: Number(group.yearCount),
        latestYear: latestAdmissionReferenceYear(yearData, rawLatestYear),
        totalMajors: majorNames.length,
        majorNames,
        riskLevel,
        isGroup: true as const,
      };
    });
  }

  /**
   * 批量查询专业组包含的专业名称
   * 优先从新的 group_majors 表查询，回退到 major_admission_scores 表
   * 返回 Map<"collegeName|majorGroup", string[]>
   */
  private async queryMajorGroupMajors(
    groups: { collegeName: string; majorGroup: string }[],
    province?: string,
    subjectType?: string,
    applicationLevel: ApplicationLevel = '本科',
    batchCategory?: string,
    gender?: string,
  ): Promise<Map<string, string[]>> {
    applicationLevel = this.normalizeApplicationLevel(applicationLevel);
    const admissionSubjectType = subjectType ? this.normalizeAdmissionSubjectType(subjectType) : undefined;
    const batchConditions = this.buildBatchPrismaConditions(applicationLevel);
    const effectiveBatchCategory = this.normalizeRecommendationBatchCategory(batchCategory);
    const effectiveGender = this.normalizeRecommendationGender(gender);
    const contextConditions = this.buildCandidateContextPrismaWhere(effectiveBatchCategory, effectiveGender);
    const result = new Map<string, string[]>();
    if (groups.length === 0) return result;

    // 检查新表是否有数据（先查group_majors，再查major_groups）
    const majorGroupCount = await this.prisma.majorGroup.count({
      where: {
        ...(province ? { province } : {}),
        ...(admissionSubjectType ? { subjectType: admissionSubjectType } : {}),
        ...((batchConditions.length || contextConditions.length) ? { AND: [...batchConditions, ...contextConditions] } : {}),
      },
    });

    return this.queryMajorGroupMajorsCore(groups, result, majorGroupCount > 0, province, admissionSubjectType, applicationLevel, effectiveBatchCategory, effectiveGender);
  }

  /**
   * 优化版：由调用方传入是否使用新表，避免重复 count 查询
   */
  private async queryMajorGroupMajorsOptimized(
    groups: { collegeName: string; majorGroup: string }[],
    useNewTable: boolean,
    province?: string,
    subjectType?: string,
    applicationLevel: ApplicationLevel = '本科',
    batchCategory?: string,
    gender?: string,
  ): Promise<Map<string, string[]>> {
    applicationLevel = this.normalizeApplicationLevel(applicationLevel);
    const admissionSubjectType = subjectType ? this.normalizeAdmissionSubjectType(subjectType) : undefined;
    const effectiveBatchCategory = this.normalizeRecommendationBatchCategory(batchCategory);
    const effectiveGender = this.normalizeRecommendationGender(gender);
    const contextCacheKey = this.buildContextCacheKey(effectiveBatchCategory, effectiveGender);
    if (groups.length === 0) return new Map();

    const result = new Map<string, string[]>();
    const seenKeys = new Set<string>();
    const uncachedGroups: { collegeName: string; majorGroup: string }[] = [];

    for (const group of groups) {
      const key = `${group.collegeName}|${group.majorGroup}`;
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);

      const cacheKey = `group:${province ?? '*'}:${admissionSubjectType ?? '*'}:${applicationLevel}:${contextCacheKey}:${useNewTable ? 'new' : 'legacy'}:${key}`;
      const cached = this.cacheGet(this.majorGroupMajorsCache, cacheKey);
      if (cached) {
        for (const [key, value] of cached.entries()) {
          result.set(key, value);
        }
      } else {
        uncachedGroups.push(group);
      }
    }

    if (uncachedGroups.length === 0) {
      this.logger.log(`queryMajorGroupMajorsOptimized 全部缓存命中`);
      return result;
    }

    this.logger.log(`queryMajorGroupMajorsOptimized 缓存命中 ${seenKeys.size - uncachedGroups.length} 个专业组，查询 ${uncachedGroups.length} 个专业组`);

    const t = Date.now();
    await this.queryMajorGroupMajorsCore(uncachedGroups, result, useNewTable, province, admissionSubjectType, applicationLevel, effectiveBatchCategory, effectiveGender);
    this.logger.log(`queryMajorGroupMajorsOptimized DB查询耗时: ${Date.now() - t}ms`);

    for (const group of uncachedGroups) {
      const key = `${group.collegeName}|${group.majorGroup}`;
      const value = result.get(key);
      if (value) {
        const cacheKey = `group:${province ?? '*'}:${admissionSubjectType ?? '*'}:${applicationLevel}:${contextCacheKey}:${useNewTable ? 'new' : 'legacy'}:${key}`;
        this.cacheSet(this.majorGroupMajorsCache, cacheKey, new Map([[key, value]]));
      }
    }

    return result;
  }

  /**
   * 查询专业组包含专业的核心逻辑
   */
  private async queryMajorGroupMajorsCore(
    groups: { collegeName: string; majorGroup: string }[],
    result: Map<string, string[]>,
    useNewTable: boolean,
    province?: string,
    subjectType?: string,
    applicationLevel: ApplicationLevel = '本科',
    batchCategory?: string,
    gender?: string,
  ): Promise<Map<string, string[]>> {
    applicationLevel = this.normalizeApplicationLevel(applicationLevel);
    const admissionSubjectType = subjectType ? this.normalizeAdmissionSubjectType(subjectType) : undefined;
    const batchConditions = this.buildBatchPrismaConditions(applicationLevel);
    const effectiveBatchCategory = this.normalizeRecommendationBatchCategory(batchCategory);
    const effectiveGender = this.normalizeRecommendationGender(gender);
    const contextConditions = this.buildCandidateContextPrismaWhere(effectiveBatchCategory, effectiveGender);
    const contextSqlCondition = this.buildCandidateContextSqlCondition('', effectiveBatchCategory, effectiveGender);
    if (useNewTable) {
      // 从新表查询 - 只查需要的院校
      const collegeNames = [...new Set(groups.map(g => g.collegeName))];
      const groupCodes = [...new Set(groups.map(g => g.majorGroup))];
      const t1 = Date.now();
      const majorGroups = await this.prisma.majorGroup.findMany({
        where: {
          ...(province ? { province } : {}),
          ...(admissionSubjectType ? { subjectType: admissionSubjectType } : {}),
          collegeName: { in: collegeNames },
          groupCode: { in: groupCodes },
          ...((batchConditions.length || contextConditions.length) ? { AND: [...batchConditions, ...contextConditions] } : {}),
        },
        select: {
          collegeName: true,
          groupCode: true,
          batch: true,
          majors: { select: { majorName: true } },
        },
      });
      this.logger.log(`新表 majorGroup 查询耗时: ${Date.now() - t1}ms, ${majorGroups.length} 条`);

      for (const group of this.filterByApplicationLevelBatch(majorGroups, applicationLevel)) {
        const key = `${group.collegeName}|${group.groupCode}`;
        const majorNames = group.majors.length > 0
          ? group.majors.map(m => m.majorName)
          : [];
        result.set(key, majorNames);
      }
      return result;
    }

    // 回退到旧表 - 使用原生SQL批量查询，避免ORM开销
    const pairKeys = [...new Set(groups.map(g => `${g.collegeName}|${g.majorGroup}`))];
    const groupPairs = pairKeys
      .map((key) => {
        const [collegeName, majorGroup] = key.split('|');
        return { collegeName, majorGroup };
      })
      .filter((item) => item.collegeName && item.majorGroup);

    this.logger.log(`查询专业组详情(旧表): ${groupPairs.length} 个专业组精确配对`);

    const t1 = Date.now();

    // 使用原生SQL，分批查询避免一次查询过多数据
    const BATCH_SIZE = 80;
    const allRows: { collegeName: string; majorGroup: string; majorName: string }[] = [];

    for (let i = 0; i < groupPairs.length; i += BATCH_SIZE) {
      const batch = groupPairs.slice(i, i + BATCH_SIZE);
      const pairConditions = batch.map(() => '(collegeName = ? AND majorGroup = ?)').join(' OR ');

      const sql = `
        SELECT DISTINCT collegeName, majorGroup, majorName
        FROM major_admission_scores
        WHERE (${pairConditions})
          AND majorGroup IS NOT NULL
          ${province ? 'AND province = ?' : ''}
          ${admissionSubjectType ? 'AND subjectType = ?' : ''}
          ${this.buildBatchSqlCondition(applicationLevel)}
          ${contextSqlCondition.sql}
      `;

      const queryParams = [
        ...batch.flatMap((item) => [item.collegeName, item.majorGroup]),
        ...(province ? [province] : []),
        ...(admissionSubjectType ? [admissionSubjectType] : []),
        ...contextSqlCondition.params,
      ];

      const rows = await this.prisma.$queryRawUnsafe<{ collegeName: string; majorGroup: string; majorName: string }[]>(
        sql, ...queryParams
      );
      allRows.push(...rows);
    }

    this.logger.log(`旧表专业组详情查询耗时: ${Date.now() - t1}ms, 共 ${allRows.length} 条`);

    for (const row of allRows) {
      if (!row.majorGroup) continue;
      const key = `${row.collegeName}|${row.majorGroup}`;
      if (!result.has(key)) {
        result.set(key, []);
      }
      result.get(key)!.push(row.majorName);
    }

    return result;
  }

  /**
   * 根据霍兰德偏好对专业组推荐结果排序
   */
  private sortMajorGroupByHollandPreference(
    items: MajorGroupItem[],
    preferences: Map<string, number>,
    userHollandCode?: string,
  ): MajorGroupItem[] {
    const keywordTypeMap = this.getKeywordTypeMap();
    let maxPossibleScore = 0;

    const itemsWithScore = items.map(item => {
      let matchScore = 0;
      const matchedTypesSet = new Set<string>();
      const searchText = item.majorNames.join(' ').toLowerCase();

      for (const [keyword, weight] of preferences.entries()) {
        if (searchText.includes(keyword.toLowerCase())) {
          matchScore += weight;
          const types = keywordTypeMap.get(keyword) || [];
          types.forEach(t => matchedTypesSet.add(t));
        }
      }

      if (matchScore > maxPossibleScore) {
        maxPossibleScore = matchScore;
      }

      return { ...item, matchScore, matchedTypesSet };
    });

    const normalizedItems = itemsWithScore.map(item => {
      const normalizedScore = maxPossibleScore > 0 ? Math.round((item.matchScore / maxPossibleScore) * 100) : 0;
      const matchedTypes = Array.from(item.matchedTypesSet);
      return {
        ...item,
        matchScore: normalizedScore,
        maxMatchScore: 100,
        matchDetails: userHollandCode && matchedTypes.length > 0 ? {
          userHollandCode,
          majorHollandCode: matchedTypes.join(''),
          matchedTypes: matchedTypes.map(t => RecommendService.HOLLAND_TYPE_NAMES[t] || t),
          matchPercentage: normalizedScore,
        } : undefined,
      };
    });

    normalizedItems.sort((a, b) => (b.matchScore || 0) - (a.matchScore || 0));
    return normalizedItems;
  }

  /**
   * 根据霍兰德代码获取专业类别偏好
   * 返回关键词到权重的映射
   */
  private getHollandMajorPreferences(
    primaryCode: string,
    scores: Record<string, number>,
  ): Map<string, number> {
    const preferences = new Map<string, number>();

    // 霍兰德代码到专业关键词的映射（更全面）
    const hollandMajorMap: Record<string, string[]> = {
      R: ['机械', '电气', '计算机', '软件', '土木', '建筑', '工程', '自动化', '电子', '信息', '材料', '能源', '动力', '测控', '车辆', '航空', '航天', '船舶', '兵器', '核'],
      I: ['数学', '物理', '化学', '生物', '医学', '药学', '基础医学', '临床', '口腔', '心理学', '统计', '精算', '天文', '地理', '环境', '生态'],
      A: ['文学', '艺术', '设计', '音乐', '舞蹈', '戏剧', '影视', '动画', '美术', '摄影', '新闻', '传播', '广告', '编导', '播音', '主持', '表演'],
      S: ['教育', '法学', '社会', '心理', '公共管理', '政治', '马克思主义', '哲学', '历史', '人类学', '民族学', '社会工作', '思想政治'],
      E: ['经济', '管理', '工商', '金融', '会计', '审计', '贸易', '商务', '营销', '人力资源', '物流', '供应链', '电商', '旅游', '酒店'],
      C: ['会计', '财务', '审计', '档案', '图书馆', '信息管理', '数据', '统计', '税务', '保险', '行政', '文秘', '编辑', '出版'],
    };

    // 根据各维度分数加权计算
    const types = ['R', 'I', 'A', 'S', 'E', 'C'];
    const maxScore = Math.max(...types.map(t => scores[t] || 0), 1);

    for (const type of types) {
      const score = scores[type] || 0;
      const normalizedScore = score / maxScore; // 归一化到 0-1
      const keywords = hollandMajorMap[type] || [];
      for (const keyword of keywords) {
        const existing = preferences.get(keyword) || 0;
        preferences.set(keyword, existing + normalizedScore);
      }
    }

    return preferences;
  }

  /**
   * 霍兰德类型中文名称映射
   */
  private static readonly HOLLAND_TYPE_NAMES: Record<string, string> = {
    R: '现实型', I: '研究型', A: '艺术型', S: '社会型', E: '企业型', C: '常规型',
  };

  /**
   * 专业类别乘数映射表
   * 根据专业名称关键词判断类别并返回乘数
   */
  private static readonly MAJOR_CATEGORY_MULTIPLIER: { keywords: string[]; multiplier: number }[] = [
    { keywords: ['计算机', '电子信息', '自动化', '软件', '人工智能', '大数据', '网络安全', '信息安全', '物联网', '集成电路', '芯片'], multiplier: 2.0 },
    { keywords: ['电气', '机械', '能源', '航空航天', '车辆', '船舶', '兵器', '核工程', '机器人', '智能制造'], multiplier: 1.6 },
    { keywords: ['临床医学', '口腔', '药学', '基础医学', '医学影像', '麻醉'], multiplier: 1.5 },
    { keywords: ['数学', '物理', '化学', '生物', '统计', '精算', '天文'], multiplier: 1.3 },
    { keywords: ['法学', '师范', '教育', '知识产权'], multiplier: 1.1 },
    { keywords: ['经济', '金融', '贸易', '保险', '投资'], multiplier: 0.8 },
    { keywords: ['工商管理', '市场营销', '旅游', '酒店', '人力资源', '物流', '供应链', '电商', '行政管理', '公共事业'], multiplier: 0.5 },
    { keywords: ['文学', '哲学', '历史', '社会学', '政治', '马克思主义', '公共管理', '社会工作', '思想政治', '国际政治'], multiplier: 0.4 },
    { keywords: ['艺术', '设计', '音乐', '舞蹈', '戏剧', '影视', '动画', '美术', '摄影', '新闻', '传播', '广告', '编导', '播音'], multiplier: 0.3 },
  ];

  /**
   * 根据专业名称关键词返回类别乘数
   * 如果没有匹配到任何类别，返回 1.0（中性）
   */
  private getMajorCategoryMultiplier(majorName: string): number {
    for (const { keywords, multiplier } of RecommendService.MAJOR_CATEGORY_MULTIPLIER) {
      if (keywords.some(keyword => majorName.includes(keyword))) {
        return multiplier;
      }
    }
    return 1.0;
  }

  /**
   * 构建关键词到霍兰德类型的反向映射
   */
  private getKeywordTypeMap(): Map<string, string[]> {
    const map = new Map<string, string[]>();
    const hollandMajorMap: Record<string, string[]> = {
      R: ['机械', '电气', '计算机', '软件', '土木', '建筑', '工程', '自动化', '电子', '信息', '材料', '能源', '动力', '测控', '车辆', '航空', '航天', '船舶', '兵器', '核'],
      I: ['数学', '物理', '化学', '生物', '医学', '药学', '基础医学', '临床', '口腔', '心理学', '统计', '精算', '天文', '地理', '环境', '生态'],
      A: ['文学', '艺术', '设计', '音乐', '舞蹈', '戏剧', '影视', '动画', '美术', '摄影', '新闻', '传播', '广告', '编导', '播音', '主持', '表演'],
      S: ['教育', '法学', '社会', '心理', '公共管理', '政治', '马克思主义', '哲学', '历史', '人类学', '民族学', '社会工作', '思想政治'],
      E: ['经济', '管理', '工商', '金融', '会计', '审计', '贸易', '商务', '营销', '人力资源', '物流', '供应链', '电商', '旅游', '酒店'],
      C: ['会计', '财务', '审计', '档案', '图书馆', '信息管理', '数据', '统计', '税务', '保险', '行政', '文秘', '编辑', '出版'],
    };
    for (const [type, keywords] of Object.entries(hollandMajorMap)) {
      for (const keyword of keywords) {
        if (!map.has(keyword)) map.set(keyword, []);
        map.get(keyword)!.push(type);
      }
    }
    return map;
  }

  /**
   * 根据霍兰德偏好对推荐结果排序
   * 计算每个推荐项的匹配分数和匹配详情，然后按分数降序排序
   */
  private sortByHollandPreference(
    items: RecommendationItem[],
    preferences: Map<string, number>,
    userHollandCode?: string,
  ): RecommendationItem[] {
    const keywordTypeMap = this.getKeywordTypeMap();
    let maxPossibleScore = 0;

    const itemsWithScore = items.map(item => {
      let matchScore = 0;
      let matchedCount = 0;
      const matchedTypesSet = new Set<string>();
      const majorName = item.majorName || '';
      const majorCategory = item.majorCategory || '';
      const searchText = `${majorName} ${majorCategory}`.toLowerCase();

      for (const [keyword, weight] of preferences.entries()) {
        if (searchText.includes(keyword.toLowerCase())) {
          matchScore += weight;
          matchedCount++;
          const types = keywordTypeMap.get(keyword) || [];
          types.forEach(t => matchedTypesSet.add(t));
        }
      }

      if (matchScore > maxPossibleScore) {
        maxPossibleScore = matchScore;
      }

      return { ...item, matchScore, matchedCount, matchedTypesSet };
    });

    const normalizedItems = itemsWithScore.map(item => {
      const normalizedScore = maxPossibleScore > 0 ? Math.round((item.matchScore / maxPossibleScore) * 100) : 0;
      const matchedTypes = Array.from(item.matchedTypesSet);
      return {
        ...item,
        matchScore: normalizedScore,
        maxMatchScore: 100,
        matchDetails: userHollandCode && matchedTypes.length > 0 ? {
          userHollandCode,
          majorHollandCode: matchedTypes.join(''),
          matchedTypes: matchedTypes.map(t => RecommendService.HOLLAND_TYPE_NAMES[t] || t),
          matchPercentage: normalizedScore,
        } : undefined,
      };
    });

    normalizedItems.sort((a, b) => (b.matchScore || 0) - (a.matchScore || 0));
    return normalizedItems;
  }

  // ============================================================
  //  byCollege – 按院校查询推荐
  // ============================================================

  async byCollege(
    province: string,
    subjectType: string,
    userRank: number,
    collegeName: string,
    applicationLevel: ApplicationLevel = '本科',
    admissionCategory?: string,
    batchCategory?: string,
    gender?: string,
    physicalProfile?: PhysicalProfile,
  ): Promise<ByCollegeResult> {
    applicationLevel = this.normalizeApplicationLevel(applicationLevel);
    const admissionSubjectType = this.normalizeAdmissionSubjectType(subjectType);
    const effectiveAdmissionCategory = this.normalizeCategoryForTrack(admissionCategory, subjectType);
    const effectiveBatchCategory = this.normalizeRecommendationBatchCategory(batchCategory);
    const effectiveGender = this.normalizeRecommendationGender(gender);
    const effectivePhysicalProfile = this.normalizePhysicalProfile(physicalProfile);
    if (!this.isSubjectTypeAllowedForCategory(admissionSubjectType, effectiveAdmissionCategory)) {
      throw new NotFoundException(`${subjectType} 不属于 ${effectiveAdmissionCategory}`);
    }
    const batchSqlCondition = this.buildBatchSqlCondition(applicationLevel);
    const contextSqlCondition = this.buildCandidateContextSqlCondition('', effectiveBatchCategory, effectiveGender);
    this.logger.log(
      `按院校推荐: 省份=${province}, 科类=${subjectType}, 批次=${effectiveBatchCategory}, 性别=${effectiveGender || '未提供'}, 位次=${userRank}, 院校=${collegeName}`,
    );

    // 1. 查询院校信息
    const college = await this.prisma.college.findFirst({
      where: { name: collegeName },
      select: {
        id: true,
        name: true,
        province: true,
        city: true,
        level: true,
        nature: true,
        is985: true,
        is211: true,
        isDoubleFirstClass: true,
      },
    });

    if (!college) {
      throw new NotFoundException(`未找到院校: ${collegeName}`);
    }

    // 2. 查询该院校在指定省份的所有专业多年平均数据
    const rows = await this.prisma.$queryRawUnsafe<GroupedAdmissionRow[]>(
      `
      SELECT
        weighted.collegeName,
        weighted.majorName,
        MIN(weighted.rawBatchName) AS rawBatchName,
        MIN(weighted.batchCategory) AS batchCategory,
        MIN(weighted.genderRequirement) AS genderRequirement,
        ROUND(SUM(weighted.minRank * weighted.weight) / SUM(weighted.weight)) AS avgRank,
        AVG(weighted.minScore) AS avgScore,
        MIN(weighted.minRank) AS strictestRank,
        JSON_ARRAYAGG(JSON_OBJECT('year', weighted.year, 'minRank', weighted.minRank)) AS yearData,
        COUNT(*) AS yearCount,
        MAX(weighted.year) AS latestYear
      FROM (
        SELECT
          d.collegeName,
          d.majorName,
          d.year,
          d.rawBatchName,
          d.batchCategory,
          d.genderRequirement,
          d.minRank,
          d.minScore,
          POWER(2, -0.5 * (latest_year.latestYear - d.year)) AS weight
        FROM (
          SELECT
            collegeName, majorName, year, province, subjectType, batch,
            MIN(COALESCE(rawBatchName, batch)) AS rawBatchName,
            MIN(COALESCE(batchCategory, 'unknown')) AS batchCategory,
            MIN(COALESCE(genderRequirement, 'unknown')) AS genderRequirement,
            MIN(minRank) AS minRank,
            MIN(minScore) AS minScore
          FROM major_admission_scores
          WHERE province = ? AND subjectType = ?
            AND collegeName = ? AND minRank IS NOT NULL
            AND collegeId IS NOT NULL AND majorId IS NOT NULL
            ${batchSqlCondition}
            ${contextSqlCondition.sql}
          GROUP BY collegeName, majorName, year, province, subjectType, batch
        ) d
        CROSS JOIN (
          SELECT MAX(year) AS latestYear
          FROM major_admission_scores
          WHERE province = ? AND subjectType = ?
            AND collegeName = ? AND minRank IS NOT NULL
            AND collegeId IS NOT NULL AND majorId IS NOT NULL
            ${batchSqlCondition}
            ${contextSqlCondition.sql}
        ) latest_year
      ) weighted
      GROUP BY weighted.collegeName, weighted.majorName
      ORDER BY avgRank ASC
      `,
      province,
      admissionSubjectType,
      collegeName,
      ...contextSqlCondition.params,
      province,
      admissionSubjectType,
      collegeName,
      ...contextSqlCondition.params,
    );

    // 3. 按冲/稳/保分组
    const {
      rushLow,
      rushHigh,
      stableLow,
      stableHigh,
      safeLow,
      safeHigh,
    } = this.buildRecallRanges(userRank, 'traditional');

    const rushRows: GroupedAdmissionRow[] = [];
    const stableRows: GroupedAdmissionRow[] = [];
    const safeRows: GroupedAdmissionRow[] = [];
    // 冲之上（更难）的也归入冲
    const verySafeRows: GroupedAdmissionRow[] = [];

    for (const row of rows) {
      const avgRank = Number(row.avgRank);
      if (avgRank >= rushLow && avgRank <= rushHigh) {
        rushRows.push(row);
      } else if (avgRank > 0 && avgRank < rushLow) {
        // 比冲的下限还小（更难），也归入冲
        rushRows.push(row);
      } else if (avgRank >= stableLow && avgRank <= stableHigh) {
        stableRows.push(row);
      } else if (avgRank >= safeLow && avgRank <= safeHigh) {
        safeRows.push(row);
      } else if (avgRank > safeHigh) {
        verySafeRows.push(row);
      }
    }

    const enrichedBuckets = await this.enrichAndMapBuckets(
      [
        { key: 'rush', riskLevel: '冲', rows: rushRows },
        { key: 'stable', riskLevel: '稳', rows: stableRows },
        { key: 'safe', riskLevel: '保', rows: [...safeRows, ...verySafeRows] },
      ],
      100,
      userRank,
      province,
      subjectType,
      effectiveBatchCategory,
      effectiveGender,
      applicationLevel,
    );
    const rush = enrichedBuckets.rush;
    const stable = enrichedBuckets.stable;
    const safe = enrichedBuckets.safe;
    const probabilityBuckets = this.rebucketByProbability([...rush, ...stable, ...safe], userRank, false);

    const result: ByCollegeResult = {
      college: {
        id: college.id,
        name: college.name,
        city: college.city ?? '',
        level: college.level ?? '',
        nature: college.nature ?? '',
        is985: college.is985,
        is211: college.is211,
        isDoubleFirstClass: college.isDoubleFirstClass,
      },
      rush: probabilityBuckets.rush,
      stable: probabilityBuckets.stable,
      safe: probabilityBuckets.safe,
    };
    this.applyPhysicalProfileFilterToResult(result, effectivePhysicalProfile, effectiveGender);
    this.applyGenderFitEvidenceToResult(result, effectiveGender);
    return result;
  }

  // ============================================================
  //  内部方法
  // ============================================================

  /**
   * 按多年最低录取位次的加权平均召回候选，同时保留最严最低位次用于概率计算。
   */
  private async queryGroupedAvg(
    province: string,
    subjectType: string,
    rankLow: number,
    rankHigh: number,
    limit?: number,
    applicationLevel: ApplicationLevel = '本科',
    admissionCategory?: string,
    batchCategory?: string,
    gender?: string,
  ): Promise<GroupedAdmissionRow[]> {
    applicationLevel = this.normalizeApplicationLevel(applicationLevel);
    limit = this.normalizeRecommendationLimit(limit);
    const admissionSubjectType = this.normalizeAdmissionSubjectType(subjectType);
    const effectiveAdmissionCategory = this.normalizeCategoryForTrack(admissionCategory, subjectType);
    const effectiveBatchCategory = this.normalizeRecommendationBatchCategory(batchCategory);
    const effectiveGender = this.normalizeRecommendationGender(gender);
    if (!this.isSubjectTypeAllowedForCategory(admissionSubjectType, effectiveAdmissionCategory)) return [];
    const precomputed = await this.queryPrecomputedGroupedAvg(
      province,
      effectiveAdmissionCategory,
      admissionSubjectType,
      applicationLevel,
      rankLow,
      rankHigh,
      limit,
      effectiveBatchCategory,
      effectiveGender,
    );
    if (precomputed) return precomputed;

    const batchSqlCondition = this.buildBatchSqlCondition(applicationLevel);
    const contextSqlCondition = this.buildCandidateContextSqlCondition('', effectiveBatchCategory, effectiveGender);
    const t = Date.now();
    const sql = `
      SELECT
        grouped.collegeName,
        grouped.majorName,
        grouped.rawBatchName,
        grouped.collegeCode,
        grouped.majorCode,
        grouped.majorFullName,
        grouped.collegeGroupCode,
        grouped.majorGroupCode,
        grouped.majorGroupName,
        grouped.selectionRequirement,
        grouped.planCount,
        grouped.batchCategory,
        grouped.genderRequirement,
        grouped.avgRank,
        grouped.avgScore,
        grouped.strictestRank,
        grouped.yearData,
        grouped.yearCount,
        grouped.latestYear,
        'major' AS referenceBasis
      FROM (
        SELECT
          weighted.collegeName,
          weighted.majorName,
          MIN(weighted.rawBatchName) AS rawBatchName,
          MIN(weighted.collegeCode) AS collegeCode,
          MIN(weighted.majorCode) AS majorCode,
          MIN(weighted.majorFullName) AS majorFullName,
          MIN(weighted.collegeGroupCode) AS collegeGroupCode,
          MIN(weighted.majorGroupCode) AS majorGroupCode,
          NULL AS majorGroupName,
          MIN(weighted.selectionRequirement) AS selectionRequirement,
          SUM(COALESCE(weighted.planCount, 0)) AS planCount,
          MIN(weighted.batchCategory) AS batchCategory,
          MIN(weighted.genderRequirement) AS genderRequirement,
          ROUND(SUM(weighted.minRank * weighted.weight) / SUM(weighted.weight)) AS avgRank,
          AVG(weighted.minScore) AS avgScore,
          MIN(weighted.minRank) AS strictestRank,
          JSON_ARRAYAGG(JSON_OBJECT('year', weighted.year, 'minRank', weighted.minRank)) AS yearData,
          COUNT(*) AS yearCount,
          MAX(weighted.year) AS latestYear
        FROM (
          SELECT
            d.collegeName,
            d.majorName,
            d.year,
            d.rawBatchName,
            d.collegeCode,
            d.majorCode,
            d.majorFullName,
            d.collegeGroupCode,
            d.majorGroupCode,
            d.selectionRequirement,
            d.planCount,
            d.batchCategory,
            d.genderRequirement,
            d.minRank,
            d.minScore,
            POWER(2, -0.5 * (latest_year.latestYear - d.year)) AS weight
          FROM (
            SELECT
              collegeName,
              majorName,
              year,
              MIN(COALESCE(rawBatchName, batch)) AS rawBatchName,
              MIN(sourceCollegeCode) AS collegeCode,
              MIN(sourceMajorCode) AS majorCode,
              MIN(sourceMajorFullName) AS majorFullName,
              MIN(sourceCollegeGroupCode) AS collegeGroupCode,
              MIN(COALESCE(NULLIF(sourceMajorGroupCode, ''), majorGroup)) AS majorGroupCode,
              MIN(selectionRequirement) AS selectionRequirement,
              SUM(COALESCE(planCount, 0)) AS planCount,
              MIN(COALESCE(batchCategory, 'unknown')) AS batchCategory,
              MIN(COALESCE(genderRequirement, 'unknown')) AS genderRequirement,
              MIN(minRank) AS minRank,
              MIN(minScore) AS minScore
            FROM major_admission_scores
            WHERE province = ? AND subjectType = ?
              AND minRank IS NOT NULL
              AND (
                NOT EXISTS (
                  SELECT 1 FROM major_admission_scores gate
                  WHERE gate.province = ? AND gate.year = 2026
                  LIMIT 1
                )
                OR year = 2026
              )
              ${batchSqlCondition}
              ${contextSqlCondition.sql}
            GROUP BY
              collegeName,
              COALESCE(rawBatchName, batch, ''),
              COALESCE(sourceCollegeCode, ''),
              COALESCE(sourceCollegeGroupCode, ''),
              COALESCE(NULLIF(sourceMajorGroupCode, ''), majorGroup, ''),
              COALESCE(sourceMajorCode, ''),
              majorName,
              COALESCE(sourceMajorFullName, ''),
              year
          ) d
          CROSS JOIN (
            SELECT MAX(year) AS latestYear
            FROM major_admission_scores
            WHERE province = ? AND subjectType = ?
              AND minRank IS NOT NULL
              AND (
                NOT EXISTS (
                  SELECT 1 FROM major_admission_scores gate
                  WHERE gate.province = ? AND gate.year = 2026
                  LIMIT 1
                )
                OR year = 2026
              )
              ${batchSqlCondition}
              ${contextSqlCondition.sql}
          ) latest_year
        ) weighted
        GROUP BY
          weighted.collegeName,
          COALESCE(weighted.rawBatchName, ''),
          COALESCE(weighted.collegeCode, ''),
          COALESCE(weighted.collegeGroupCode, ''),
          COALESCE(weighted.majorGroupCode, ''),
          COALESCE(weighted.majorCode, ''),
          weighted.majorName,
          COALESCE(weighted.majorFullName, '')
      ) grouped
      WHERE grouped.avgRank >= ? AND grouped.avgRank <= ?
      ORDER BY grouped.avgRank ASC
      ${this.recommendationLimitSql(limit)}
    `;
    const result = await this.prisma.$queryRawUnsafe(
      sql,
      province,
      admissionSubjectType,
      province,
      ...contextSqlCondition.params,
      province,
      admissionSubjectType,
      province,
      ...contextSqlCondition.params,
      rankLow,
      rankHigh,
      ...this.recommendationLimitParams(limit),
    ) as unknown as GroupedAdmissionRow[];
    this.logger.log(`queryGroupedAvg 耗时: ${Date.now() - t}ms, 范围[${rankLow}-${rankHigh}], 返回 ${result.length} 条`);
    return result;
  }

  /**
   * 优先读取预计算候选表。返回 null 表示表不存在或该省/科类/层级尚未覆盖，需要回退旧聚合。
   * 返回 [] 表示已覆盖但当前位次范围没有候选，避免再次触发慢查询。
   */
  private async queryPrecomputedGroupedAvg(
    province: string,
    admissionCategory: AdmissionCategory,
    admissionSubjectType: string,
    applicationLevel: ApplicationLevel,
    rankLow: number,
    rankHigh: number,
    limit?: number,
    batchCategory?: string,
    gender?: string,
  ): Promise<GroupedAdmissionRow[] | null> {
    limit = this.normalizeRecommendationLimit(limit);
    const effectiveBatchCategory = this.normalizeRecommendationBatchCategory(batchCategory);
    const effectiveGender = this.normalizeRecommendationGender(gender);
    const contextCondition = this.buildCandidateContextSqlCondition('', effectiveBatchCategory, effectiveGender, true);
    const t = Date.now();
    try {
      const rows = await this.prisma.$queryRawUnsafe(
        `
          SELECT
            collegeName,
            collegeName AS canonicalCollegeName,
            majorName,
            rawBatchName,
            sourceCollegeCode AS collegeCode,
            sourceMajorCode AS majorCode,
            sourceMajorFullName AS majorFullName,
            sourceCollegeGroupCode AS collegeGroupCode,
            NULLIF(sourceMajorGroupCode, '') AS majorGroupCode,
            NULLIF(sourceMajorGroupCode, '') AS majorGroup,
            NULL AS majorGroupName,
            selectionRequirement,
            planCount,
            avgRank,
            avgScore,
            strictestRank,
            yearData,
            yearCount,
            latestYear,
            tipDataVersion,
            admissionRemark,
            advisoryNote,
            heightRequirement,
            colorVisionRequirement,
            physicalExamTip,
            batchCategory,
            genderRequirement,
            'major' AS referenceBasis
          FROM recommendation_rank_index
          WHERE province = ?
            AND admissionCategory = ?
            AND subjectType = ?
            AND applicationLevel = ?
            ${contextCondition.sql}
            AND avgRank >= ?
            AND avgRank <= ?
          ORDER BY avgRank ASC
          ${this.recommendationLimitSql(limit)}
        `,
        province,
        admissionCategory,
        admissionSubjectType,
        applicationLevel,
        ...contextCondition.params,
        rankLow,
        rankHigh,
        ...this.recommendationLimitParams(limit),
      ) as unknown as GroupedAdmissionRow[];

      if (rows.length > 0) {
        this.logger.log(
          `queryGroupedAvg(precomputed) 耗时: ${Date.now() - t}ms, 范围[${rankLow}-${rankHigh}], 返回 ${rows.length} 条`,
        );
        return rows;
      }

      const coverage = await this.prisma.$queryRawUnsafe(
        `
          SELECT 1 AS ok
          FROM recommendation_rank_index_coverage
          WHERE province = ?
            AND admissionCategory = ?
            AND subjectType = ?
            AND applicationLevel = ?
            ${contextCondition.sql}
          LIMIT 1
        `,
        province,
        admissionCategory,
        admissionSubjectType,
        applicationLevel,
        ...contextCondition.params,
      ) as unknown as Array<{ ok: number }>;

      if (coverage.length > 0) {
        this.logger.log(
          `queryGroupedAvg(precomputed) 耗时: ${Date.now() - t}ms, 范围[${rankLow}-${rankHigh}], 返回 0 条`,
        );
        return [];
      }

      this.logger.warn(
        `recommendation_rank_index 未覆盖 ${province}/${admissionCategory}/${admissionSubjectType}/${applicationLevel}，回退实时聚合`,
      );
      return null;
    } catch (error: any) {
      const message = String(error?.message || error);
      if (
        error?.code === 'P2010' ||
        error?.code === 'ER_NO_SUCH_TABLE' ||
        message.includes("doesn't exist") ||
        message.includes('recommendation_rank_index')
      ) {
        this.logger.warn('recommendation_rank_index 不可用，回退实时聚合');
        return null;
      }
      throw error;
    }
  }

  /**
   * 批量查询院校信息，返回 Map<collegeName, CollegeInfo>
   */
  private async queryCollegeMap(collegeNames: string[]) {
    const uniqueNames = [...new Set(collegeNames.map((name) => String(name || '').trim()).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));
    if (uniqueNames.length === 0) return new Map();

    const cacheKey = `names:${uniqueNames.join('|')}`;
    const cached = this.cacheGet(this.collegeMapCache, cacheKey);
    if (cached) return cached;

    const globalCacheKey = '__all_colleges__';
    let allCached = this.cacheGet(this.collegeMapCache, globalCacheKey);
    if (!allCached) {
      const tAll = Date.now();
      const [colleges, reviews] = await Promise.all([
        this.prisma.college.findMany({
          select: {
            id: true,
            name: true,
            province: true,
            city: true,
            level: true,
            nature: true,
            is985: true,
            is211: true,
            isDoubleFirstClass: true,
            description: true,
            postgradRate: true,
          },
        }),
        this.prisma.collegeReview.findMany({
          select: { collegeName: true, review: true, rating: true },
          orderBy: { rating: 'desc' },
        }).catch(() => [] as any[]),
      ]);
      const reviewMap = new Map<string, any>();
      for (const review of reviews as any[]) {
        if (!reviewMap.has(review.collegeName)) reviewMap.set(review.collegeName, review);
      }
      allCached = new Map<string, any>();
      for (const c of colleges) {
        const review = reviewMap.get(c.name);
        if (review?.review) {
          (c as any).collegeReviewSummary = review.review.length > 100
            ? review.review.substring(0, 100) + '...'
            : review.review;
        }
        allCached.set(c.name, c);
      }
      this.cacheSet(this.collegeMapCache, globalCacheKey, allCached);
      this.logger.log(`queryCollegeMap 全量缓存预热耗时: ${Date.now() - tAll}ms, ${colleges.length} 个院校`);
    }

    const resultMap = new Map<string, any>();
    for (const name of uniqueNames) {
      resultMap.set(name, allCached.get(name) || allCached.get(canonicalCollegeNameOf(name)));
    }
    this.cacheSet(this.collegeMapCache, cacheKey, resultMap);
    return resultMap;
  }

  /**
   * 批量查询专业信息，返回 Map<majorName, MajorInfo>
   */
  private async queryMajorMap(majorNames: string[]) {
    const uniqueNames = [...new Set(majorNames.map((name) => String(name || '').trim()).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'));
    if (uniqueNames.length === 0) return new Map();

    const cacheKey = `names:${uniqueNames.join('|')}`;
    const cached = this.cacheGet(this.majorMapCache, cacheKey);
    if (cached) return cached;

    const globalCacheKey = '__all_majors__';
    let allCached = this.cacheGet(this.majorMapCache, globalCacheKey);
    if (!allCached) {
      const tAll = Date.now();
      const majors = await this.prisma.major.findMany({
        select: {
          id: true,
          code: true,
          name: true,
          categoryCode: true,
          category: true,
          door: true,
          degree: true,
          description: true,
          relatedMajors: true,
          categoryMultiplier: true,
        },
      });
      allCached = new Map<string, any>();
      for (const m of majors) {
        allCached.set(m.name, m);
      }
      this.cacheSet(this.majorMapCache, globalCacheKey, allCached);
      this.logger.log(`queryMajorMap 全量缓存预热耗时: ${Date.now() - tAll}ms, ${majors.length} 个专业`);
    }

    const result = new Map<string, any>();
    for (const name of uniqueNames) {
      result.set(name, allCached.get(name));
    }
    this.cacheSet(this.majorMapCache, cacheKey, result);
    return result;
  }

  /**
   * 批量查询专业薪资数据，返回 Map<majorName, { salary, employmentRate }>
   */
  private async queryMajorSalaryMap(majorNames: string[]): Promise<Map<string, { salary: number; employmentRate: number }>> {
    const result = new Map<string, { salary: number; employmentRate: number }>();
    if (majorNames.length === 0) return result;

    try {
      const majors = await this.prisma.major.findMany({
        where: { name: { in: majorNames } },
        select: {
          name: true,
          averageSalary: true,
          employmentRate: true,
        },
      });

      for (const m of majors) {
        const salary = m.averageSalary ? Number(m.averageSalary) : 0;
        const employmentRate = m.employmentRate ? Number(m.employmentRate) : 0;
        if (salary > 0 || employmentRate > 0) {
          result.set(m.name, { salary, employmentRate });
        }
      }
    } catch (e) {
      this.logger.warn(`查询专业薪资数据失败: ${e}`);
    }

    return result;
  }

  private mapGroupedAdmissionRows(
    rows: GroupedAdmissionRow[],
    riskLevel: RecommendationItem['riskLevel'],
    userRank: number | undefined,
    batchCategory: string | undefined,
    collegeMap: Map<string, any>,
    majorMap: Map<string, any>,
    admissionTipMap: Map<string, AdmissionTips>,
    majorGroupContextMap?: Map<string, MajorGroupIndexRow>,
  ): RecommendationItem[] {
    return rows.map((row) => {
      const canonicalCollegeName = canonicalCollegeNameOf(row.canonicalCollegeName || row.collegeName);
      const c = collegeMap.get(row.collegeName) || collegeMap.get(canonicalCollegeName);
      const m = majorMap.get(row.majorName);
      const majorGroupCode = String(row.majorGroupCode || '').trim();
      const itemBatchCategory = normalizeBatchCategory(row.batchCategory ?? batchCategory, this.normalizeRecommendationBatchCategory(batchCategory));
      const itemGenderRequirement = String(row.genderRequirement || 'unknown').trim() || 'unknown';
      const groupContext = majorGroupCode
        ? majorGroupContextMap?.get([
            row.collegeName,
            majorGroupCode,
            String(row.rawBatchName || '').trim(),
            itemBatchCategory,
            itemGenderRequirement,
          ].join('|'))
        : undefined;
      const groupMajorNames = groupContext ? this.extractMajorNamesFromGroup(groupContext) : [];
      const groupRemarkMap = this.parseMajorRemarkData(groupContext?.majorRemarkData);
      const majorMetadata = groupRemarkMap.get(row.majorName);
      const tipKey = `${row.collegeName}|${row.majorName}|${itemBatchCategory}|${itemGenderRequirement}`;
      const tips = this.hasPrecomputedTips(row)
        ? this.tipsFromPrecomputed(row)
        : (majorMetadata || admissionTipMap.get(tipKey) || this.buildAdmissionTips(row.admissionRemark));

      const avgRankNum = Math.round(Number(row.avgRank));
      const strictestRankNum = row.strictestRank != null
        ? Math.round(Number(row.strictestRank))
        : avgRankNum;
      const probabilityYearData = this.parseGroupedYearData(
        row,
        avgRankNum,
        Number(row.latestYear) || new Date().getFullYear(),
      );
      return {
        collegeName: row.collegeName,
        canonicalCollegeName,
        collegeCity: c?.city ?? undefined,
        collegeLevel: c?.level ?? undefined,
        collegeNature: c?.nature ?? undefined,
        is985: c?.is985 ?? false,
        is211: c?.is211 ?? false,
        isDoubleFirstClass: c?.isDoubleFirstClass ?? false,
        majorName: row.majorName,
        collegeCode: row.collegeCode ?? undefined,
        majorCode: row.majorCode ?? undefined,
        majorFullName: row.majorFullName ?? undefined,
        collegeGroupCode: row.collegeGroupCode ?? undefined,
        majorGroup: majorGroupCode || undefined,
        majorGroupCode: majorGroupCode || undefined,
        majorGroupName: row.majorGroupName ?? groupContext?.groupDisplayName ?? undefined,
        majorGroupMajors: groupMajorNames.filter((majorName) => majorName !== row.majorName),
        majorGroupMajorsCount: groupContext?.majorCount == null ? undefined : Number(groupContext.majorCount),
        groupAvgRank: groupContext?.avgRank == null ? null : Math.round(Number(groupContext.avgRank)),
        groupAvgScore: nullableRoundedNumber(groupContext?.avgScore),
        referenceBasis: row.referenceBasis === 'group_fallback' ? 'group_fallback' : 'major',
        planCount: row.planCount == null ? undefined : Number(row.planCount),
        selectionRequirement: majorMetadata?.selectionRequirement ?? row.selectionRequirement ?? groupContext?.selectionRequirement ?? undefined,
        majorCategory: m?.category ?? undefined,
        majorDegree: m?.degree ?? undefined,
        rawBatchName: row.rawBatchName ?? null,
        batchCategory: row.batchCategory ?? itemBatchCategory,
        genderRequirement: row.genderRequirement ?? itemGenderRequirement,
        admissionRemark: tips.admissionRemark,
        advisoryNote: tips.advisoryNote,
        heightRequirement: tips.heightRequirement,
        colorVisionRequirement: tips.colorVisionRequirement,
        physicalExamTip: tips.physicalExamTip,
        avgRank: avgRankNum,
        avgScore: nullableRoundedNumber(row.avgScore),
        ...this.calculateAdmissionProbabilities(
          userRank,
          avgRankNum,
          probabilityYearData.length > 0
            ? probabilityYearData
            : this.buildStrictestYearData(strictestRankNum, Number(row.latestYear) || new Date().getFullYear()),
        ),
        yearCount: Number(row.yearCount),
        latestYear: latestAdmissionReferenceYear(probabilityYearData, Number(row.latestYear)),
        riskLevel,
        ...this.getPostgradInfo(c),
        collegeId: c?.id,
        majorId: m?.id,
        collegeDesc: c?.description?.substring(0, 100) || '',
        majorDesc: m?.description?.substring(0, 100) || '',
        categoryMultiplier: m?.categoryMultiplier ? Number(m.categoryMultiplier) : undefined,
        isSpecialMajor: false,
        collegeReviewSummary: (c as any)?.collegeReviewSummary || undefined,
      };
    });
  }

  private async markSpecialMajors(items: RecommendationItem[]): Promise<void> {
    try {
      const collegeIds = [...new Set(items.map(i => i.collegeId).filter(Boolean))];
      if (collegeIds.length === 0) return;
      const cacheKey = '__special_major_set__';
      let specialSet = this.cacheGet(this.specialMajorSetCache, cacheKey);
      if (!specialSet) {
        const specialMajors = await this.prisma.collegeMajor.findMany({
          where: { isSpecial: true },
          select: {
            collegeId: true,
            major: { select: { name: true } },
          },
        });
        specialSet = new Set(specialMajors.map((sm) => `${sm.collegeId}|${sm.major.name}`));
        this.cacheSet(this.specialMajorSetCache, cacheKey, specialSet);
      }
      for (const item of items) {
        if (item.collegeId && item.majorName) {
          item.isSpecialMajor = specialSet.has(`${item.collegeId}|${item.majorName}`);
        }
      }
    } catch (e) {
      // 静默失败
    }
  }

  private async enrichAndMapBuckets(
    buckets: Array<{
      key: 'rush' | 'stable' | 'safe' | 'bottom';
      riskLevel: RecommendationItem['riskLevel'];
      rows: GroupedAdmissionRow[];
    }>,
    limit?: number,
    userRank?: number,
    province?: string,
    subjectType?: string,
    batchCategory?: string,
    gender?: string,
    applicationLevel: ApplicationLevel = '本科',
  ): Promise<Record<'rush' | 'stable' | 'safe' | 'bottom', RecommendationItem[]>> {
    const t = Date.now();
    const slicedBuckets = buckets.map((bucket) => ({
      ...bucket,
      rows: this.limitItems(bucket.rows, limit),
    }));
    const allRows = slicedBuckets.flatMap((bucket) => bucket.rows);
    if (allRows.length === 0) {
      return { rush: [], stable: [], safe: [], bottom: [] };
    }

    const collegeNames = [...new Set(allRows.flatMap((r) => [r.collegeName, canonicalCollegeNameOf(r.collegeName)]))];
    const majorNames = [...new Set(allRows.map((r) => r.majorName))];
    const rowsNeedingRuntimeTipLookup = allRows.filter((row) => !this.hasPrecomputedTips(row));

    const [collegeMap, majorMap, admissionTipMap, majorGroupContextMap] = await Promise.all([
      this.queryCollegeMap(collegeNames),
      this.queryMajorMap(majorNames),
      rowsNeedingRuntimeTipLookup.length > 0
        ? this.queryAdmissionTipMap(
            rowsNeedingRuntimeTipLookup,
            province,
            subjectType,
            batchCategory,
            gender,
          )
        : Promise.resolve(new Map<string, AdmissionTips>()),
      this.queryMajorGroupContextMap(
        allRows,
        province,
        subjectType,
        applicationLevel,
        batchCategory,
        gender,
      ),
    ]);

    const result: Record<'rush' | 'stable' | 'safe' | 'bottom', RecommendationItem[]> = {
      rush: [],
      stable: [],
      safe: [],
      bottom: [],
    };

    for (const bucket of slicedBuckets) {
      result[bucket.key] = this.mapGroupedAdmissionRows(
        bucket.rows,
        bucket.riskLevel,
        userRank,
        batchCategory,
        collegeMap,
        majorMap,
        admissionTipMap,
        majorGroupContextMap,
      );
    }

    await this.markSpecialMajors([...result.rush, ...result.stable, ...result.safe, ...result.bottom]);
    this.logger.log(`enrichAndMapBuckets 耗时: ${Date.now() - t}ms, ${allRows.length} 条`);
    return result;
  }

  /**
   * 丰富原始行 + 映射为 RecommendationItem
   */
  private async enrichAndMap(
    rows: GroupedAdmissionRow[],
    riskLevel: '冲' | '稳' | '保' | '垫底',
    limit?: number,
    userRank?: number,
    province?: string,
    subjectType?: string,
    batchCategory?: string,
    gender?: string,
  ): Promise<RecommendationItem[]> {
    const t = Date.now();
    const sliced = this.limitItems(rows, limit);

    // 收集去重的院校名和专业名
    const collegeNames = [...new Set(sliced.flatMap((r) => [r.collegeName, canonicalCollegeNameOf(r.collegeName)]))];
    const majorNames = [...new Set(sliced.map((r) => r.majorName))];

    const rowsNeedingRuntimeTipLookup = sliced.filter((row) => !this.hasPrecomputedTips(row));
    const [collegeMap, majorMap, admissionTipMap, majorGroupContextMap] = await Promise.all([
      this.queryCollegeMap(collegeNames),
      this.queryMajorMap(majorNames),
      rowsNeedingRuntimeTipLookup.length > 0
        ? this.queryAdmissionTipMap(
            rowsNeedingRuntimeTipLookup,
            province,
            subjectType,
            batchCategory,
            gender,
          )
        : Promise.resolve(new Map<string, AdmissionTips>()),
      this.queryMajorGroupContextMap(
        sliced,
        province,
        subjectType,
        undefined,
        batchCategory,
        gender,
      ),
    ]);

    const result = this.mapGroupedAdmissionRows(
      sliced,
      riskLevel,
      userRank,
      batchCategory,
      collegeMap,
      majorMap,
      admissionTipMap,
      majorGroupContextMap,
    );

    await this.markSpecialMajors(result);

    this.logger.log(`enrichAndMap 耗时: ${Date.now() - t}ms, ${riskLevel} ${sliced.length} 条`);
    return result;
  }


  // ============================================================
  //  选科过滤（专业组模式）
  // ============================================================

  // ============================================================
  //  用户偏好筛选方法
  // ============================================================

  /**
   * 区域→省份映射
   */
  private readonly REGION_PROVINCE_MAP: Record<string, string[]> = {
    '华东': ['上海', '江苏', '浙江', '安徽', '福建', '江西', '山东'],
    '华北': ['北京', '天津', '河北', '山西', '内蒙古'],
    '华南': ['广东', '广西', '海南'],
    '华中': ['河南', '湖北', '湖南'],
    '西南': ['重庆', '四川', '贵州', '云南', '西藏'],
    '西北': ['陕西', '甘肃', '青海', '宁夏', '新疆'],
    '东北': ['辽宁', '吉林', '黑龙江'],
  };

  /**
   * 将用户选择的区域/省份混合数组转换为省份列表
   */
  private mapRegionsToProvinces(regionPreference: string[]): string[] {
    const provinces = new Set<string>();
    for (const item of regionPreference) {
      const regionProvinces = this.REGION_PROVINCE_MAP[item];
      if (regionProvinces) {
        regionProvinces.forEach(p => provinces.add(p));
      } else {
        // 如果不是区域名，当作省份名
        provinces.add(item);
      }
    }
    return Array.from(provinces);
  }

  /**
   * 地域偏好软筛选：将匹配的院校排在前面，不完全排除
   */
  private applyRegionPreference<T extends { collegeName: string; collegeCity?: string }>(
    items: T[],
    preferredProvinces: string[],
    mode: 'soft' | 'hard' = 'hard',
  ): T[] {
    if (preferredProvinces.length === 0) return items;

    const matching: T[] = [];
    const nonMatching: T[] = [];

    for (const item of items) {
      const collegeData = this.getCollegeFromCache(item.collegeName);
      const collegeProvince = collegeData?.province || '';
      const collegeCity = item.collegeCity || collegeData?.city || '';
      const isMatch = preferredProvinces.some(p => (
        (collegeProvince && (collegeProvince.includes(p) || p.includes(collegeProvince))) ||
        (collegeCity && (collegeCity.includes(p) || p.includes(collegeCity)))
      ));

      if (isMatch) {
        matching.push(item);
      } else {
        nonMatching.push(item);
      }
    }

    return mode === 'hard' ? matching : [...matching, ...nonMatching];
  }

  /**
   * 从缓存中获取院校数据（不触发新查询）
   */
  private getCollegeFromCache(collegeName: string): any | null {
    const globalCacheKey = '__all_colleges__';
    const allCached = this.cacheGet(this.collegeMapCache, globalCacheKey);
    if (allCached) {
      return allCached.get(collegeName) || null;
    }
    return null;
  }

  /**
   * 院校倾向硬筛选
   */
  private filterByCollegePreference<T extends { is985: boolean; is211: boolean; isDoubleFirstClass: boolean; collegeLevel?: string; collegeNature?: string }>(
    items: T[],
    preferences: string[],
  ): T[] {
    return items.filter(item => {
      return preferences.some(pref => {
        switch (pref) {
          case '985': return item.is985;
          case '211': return item.is211;
          case '双一流': return item.isDoubleFirstClass;
          case '一本': return item.collegeLevel === '一本' || item.collegeLevel === '本科' || item.is985 || item.is211;
          case '公办': return item.collegeNature === '公办';
          default: return true;
        }
      });
    });
  }

  private filterByPostgrad<T extends Partial<RecommendationItem>>(items: T[]): T[] {
    return items.filter(item => this.isPostgradEligible(item));
  }

  private async applyPreferenceFiltersToResult(
    result: RecommendResult,
    preferences: UserPreferences | undefined,
    province: string,
    labelPrefix = 'Step6',
  ): Promise<string[]> {
    const preferenceApplied = [...(result.meta.preferenceApplied || [])];
    if (!preferences) {
      result.meta.preferenceApplied = preferenceApplied;
      return preferenceApplied;
    }

    const beforePrefilter = {
      rush: result.rush.length,
      stable: result.stable.length,
      safe: result.safe.length,
      bottom: result.bottom?.length ?? 0,
    };

    const regionPreference = (preferences.regionPreference || []).filter(item => item && item !== '不限');
    if (regionPreference.length > 0) {
      const regionProvinces = this.mapRegionsToProvinces(regionPreference);
      if (regionProvinces.length > 0) {
        const mode = preferences.regionPreferenceMode === 'soft' ? 'soft' : 'hard';
        result.rush = this.applyRegionPreference(result.rush, regionProvinces, mode);
        result.stable = this.applyRegionPreference(result.stable, regionProvinces, mode);
        result.safe = this.applyRegionPreference(result.safe, regionProvinces, mode);
        if (result.bottom) result.bottom = this.applyRegionPreference(result.bottom, regionProvinces, mode);
        preferenceApplied.push(
          mode === 'hard'
            ? `地域硬筛选(${regionPreference.join(',')})`
            : `地域(${regionPreference.join(',')})`,
        );
      }
    }

    const collegePreference = (preferences.collegePreference || []).filter(item => item && item !== '不限');
    if (collegePreference.length > 0) {
      result.rush = this.filterByCollegePreference(result.rush, collegePreference);
      result.stable = this.filterByCollegePreference(result.stable, collegePreference);
      result.safe = this.filterByCollegePreference(result.safe, collegePreference);
      if (result.bottom) result.bottom = this.filterByCollegePreference(result.bottom, collegePreference);
      preferenceApplied.push(`院校(${collegePreference.join(',')})`);
    }

    const tuitionFilter = this.getTuitionFilterOptions(preferences.tuitionPreference);
    if (tuitionFilter.shouldApply) {
      const allItems = [...result.rush, ...result.stable, ...result.safe, ...(result.bottom || [])];
      const tuitionMap = tuitionFilter.tuitionLimit ? await this.queryTuitionMap(allItems) : new Map<string, number>();
      const strictMissingTuition = Boolean(tuitionFilter.tuitionLimit) && this.isStrict2026PlanProvince(province);
      result.rush = this.filterByTuition(result.rush, tuitionFilter, tuitionMap, strictMissingTuition);
      result.stable = this.filterByTuition(result.stable, tuitionFilter, tuitionMap, strictMissingTuition);
      result.safe = this.filterByTuition(result.safe, tuitionFilter, tuitionMap, strictMissingTuition);
      if (result.bottom) result.bottom = this.filterByTuition(result.bottom, tuitionFilter, tuitionMap, strictMissingTuition);
      preferenceApplied.push(`学费(${tuitionFilter.label})`);
    }

    const targetMajors = (preferences.targetMajors || []).filter(item => item && item !== '不限');
    if (targetMajors.length > 0) {
      result.rush = this.filterByTargetMajors(result.rush, targetMajors);
      result.stable = this.filterByTargetMajors(result.stable, targetMajors);
      result.safe = this.filterByTargetMajors(result.safe, targetMajors);
      if (result.bottom) result.bottom = this.filterByTargetMajors(result.bottom, targetMajors);
      preferenceApplied.push(`目标专业筛选(${targetMajors.slice(0, 3).join(',')}${targetMajors.length > 3 ? '...' : ''})`);
    }

    if (preferences.requirePostgrad === true) {
      result.rush = this.filterByPostgrad(result.rush);
      result.stable = this.filterByPostgrad(result.stable);
      result.safe = this.filterByPostgrad(result.safe);
      if (result.bottom) result.bottom = this.filterByPostgrad(result.bottom);
      preferenceApplied.push('只看可保研');
    }

    if (preferences.priorityStrategy) {
      if (preferences.priorityStrategy === '院校优先' && !preferenceApplied.includes('院校优先')) {
        preferenceApplied.push('院校优先');
      } else if (preferences.priorityStrategy === '专业优先' && !preferenceApplied.includes('专业优先')) {
        preferenceApplied.push('专业优先');
      }
    }

    this.refreshRecommendMetaTotals(result);
    result.meta.preferenceApplied = preferenceApplied;
    this.logger.log(
      `${labelPrefix}: 偏好筛选完成 [${preferenceApplied.join(', ')}] 冲${beforePrefilter.rush}→${result.rush.length}, 稳${beforePrefilter.stable}→${result.stable.length}, 保${beforePrefilter.safe}→${result.safe.length}, 垫底${beforePrefilter.bottom}→${result.bottom?.length ?? 0}`,
    );
    return preferenceApplied;
  }

  /**
   * 查询专业组的学费信息
   * 返回 Map<"collegeName|majorGroup", number> (最低学费)
   */
  private async queryTuitionMap<T extends { collegeName: string; majorGroup?: string | null; majorGroupCode?: string | null; majorName?: string | null }>(
    items: T[],
  ): Promise<Map<string, number>> {
    const result = new Map<string, number>();

    // 收集需要查询的 collegeName 列表
    const collegeNames = [...new Set(items.map(i => i.collegeName))];
    if (collegeNames.length === 0) return result;

    try {
      // 从 group_majors 表查询学费
      const groupMajors = await this.prisma.groupMajor.findMany({
        where: {
          group: {
            collegeName: { in: collegeNames },
          },
          tuitionFee: { not: null },
        },
        select: {
          majorName: true,
          tuitionFee: true,
          group: {
            select: {
              collegeName: true,
              groupCode: true,
            },
          },
        },
      });

      for (const gm of groupMajors) {
        if (!gm.tuitionFee) continue;
        // 解析学费：可能是 "5000", "5000元/年", "5000元" 等
        const fee = this.parseTuitionFeeValue(gm.tuitionFee);
        if (fee) {
          const collegeName = gm.group.collegeName;
          const groupCode = gm.group.groupCode;
          const majorName = gm.majorName;
          const groupMinKey = `${collegeName}|${groupCode}`;
          const groupMaxKey = `${collegeName}|${groupCode}|__MAX__`;
          const majorInGroupKey = `${collegeName}|${groupCode}|${majorName}`;
          const collegeMajorKey = `${collegeName}|${majorName}`;
          const existingGroupMin = result.get(groupMinKey);
          if (!existingGroupMin || fee < existingGroupMin) {
            result.set(groupMinKey, fee);
          }
          const existingGroupMax = result.get(groupMaxKey);
          if (!existingGroupMax || fee > existingGroupMax) {
            result.set(groupMaxKey, fee);
          }
          const existingMajorInGroup = result.get(majorInGroupKey);
          if (!existingMajorInGroup || fee < existingMajorInGroup) {
            result.set(majorInGroupKey, fee);
          }
          const existingCollegeMajor = result.get(collegeMajorKey);
          if (!existingCollegeMajor || fee < existingCollegeMajor) {
            result.set(collegeMajorKey, fee);
          }
        }
      }
    } catch (e) {
      this.logger.warn(`查询学费数据失败: ${e}`);
    }

    return result;
  }

  /**
   * 学费倾向筛选
   */
  private filterByTuition<T extends { collegeName: string; majorGroup?: string | null; majorGroupCode?: string | null; majorName?: string | null }>(
    items: T[],
    options: TuitionFilterOptions,
    tuitionMap: Map<string, number>,
    strictMissingTuition = false,
  ): T[] {
    return items.filter(item => {
      if (!options.allowSinoForeign && this.isSinoForeignCooperation(item)) return false;
      if (!options.allowMinTai && this.isMinTaiCooperation(item)) return false;
      if (!options.tuitionLimit) return true;

      const groupCode = String(item.majorGroup || item.majorGroupCode || '').trim();
      const majorName = String(item.majorName || '').trim();
      let fee: number | undefined;

      if (strictMissingTuition && !groupCode) return false;

      if (groupCode && majorName) {
        fee = tuitionMap.get(`${item.collegeName}|${groupCode}|${majorName}`);
      }
      if (fee === undefined && majorName && !strictMissingTuition) {
        fee = tuitionMap.get(`${item.collegeName}|${majorName}`);
      }
      if (fee === undefined && groupCode) {
        fee = tuitionMap.get(`${item.collegeName}|${groupCode}${strictMissingTuition ? '|__MAX__' : ''}`)
          ?? tuitionMap.get(`${item.collegeName}|${groupCode}`);
      }
      if (fee === undefined) return !strictMissingTuition;
      return fee <= options.tuitionLimit;
    });
  }

  private parseTuitionFeeValue(raw?: string | null): number | undefined {
    const text = String(raw || '').trim();
    if (!text) return undefined;
    const wanMatch = text.match(/(\d+(?:\.\d+)?)\s*万/);
    if (wanMatch) {
      const fee = Number(wanMatch[1]) * 10000;
      return Number.isFinite(fee) && fee > 0 ? Math.round(fee) : undefined;
    }
    const match = text.match(/(\d+(?:\.\d+)?)/);
    if (!match) return undefined;
    const fee = Number(match[1]);
    return Number.isFinite(fee) && fee > 0 ? Math.round(fee) : undefined;
  }

  private isSinoForeignCooperation(item: any): boolean {
    const text = this.cooperationSearchText(item);
    if (!text) return false;
    if (this.isMinTaiCooperation(item) && !/中外|国际|中美|中英|中澳|中加|中德|中法|中俄|中日|中韩|中荷|中爱|中意|中西|中瑞|中芬/.test(text)) return false;
    return /中外合作|中外合办|中外联合|中外|合作办学|国际本科|国际学院|国际项目|联合培养|中美|中英|中澳|中加|中德|中法|中俄|中日|中韩|中荷|中爱|中意|中西|中瑞|中芬/.test(text);
  }

  private isMinTaiCooperation(item: any): boolean {
    return /闽台合作|闽台|闽港澳|台港澳|海峡两岸/.test(this.cooperationSearchText(item));
  }

  private cooperationSearchText(item: any): string {
    const details = Array.isArray(item?.majorDetails)
      ? item.majorDetails.flatMap((detail: any) => [detail?.majorName, detail?.majorDesc, detail?.majorCategory])
      : [];
    return [
      item?.collegeName,
      item?.majorName,
      item?.majorFullName,
      item?.majorGroup,
      item?.majorGroupCode,
      item?.majorGroupName,
      item?.groupName,
      item?.rawBatchName,
      item?.admissionRemark,
      item?.advisoryNote,
      item?.selectionRequirement,
      item?.collegeNature,
      item?.majorCategory,
      item?.majorDesc,
      ...(Array.isArray(item?.majorGroupMajors) ? item.majorGroupMajors : []),
      ...details,
    ].filter(Boolean).join(' ');
  }

  /**
   * 目标专业硬筛选：任一目标或其相关专业命中即保留。
   */
  private filterByTargetMajors<T extends TargetMajorCandidate>(
    items: T[],
    targetMajors: string[],
  ): T[] {
    const index = this.buildTargetMajorIndex(targetMajors);
    if (index.targetTerms.size === 0 && index.expandedTerms.size === 0 && index.relatedCategories.size === 0) {
      return [];
    }
    return items.filter(item => this.matchesTargetMajor(item, index));
  }

  private buildTargetMajorIndex(targetMajors: string[]): TargetMajorIndex {
    const targetTerms = new Set<string>();
    const expandedTerms = new Set<string>();
    const relatedCategories = new Set<string>();

    for (const target of targetMajors || []) {
      for (const term of this.normalizeMajorTerms(target)) {
        if (this.isUsefulMajorTerm(term)) {
          targetTerms.add(term);
          expandedTerms.add(term);
        }
      }
    }

    if (targetTerms.size === 0) return { targetTerms, expandedTerms, relatedCategories };

    const allMajorMap = this.cacheGet(this.majorMapCache, '__all_majors__') || new Map<string, any>();
    const allMajors = Array.from(allMajorMap.values()).filter(Boolean);
    const majorsByCode = new Map<string, any>();
    const majorsByName = new Map<string, any>();

    for (const major of allMajors) {
      if (major?.code) majorsByCode.set(String(major.code), major);
      if (major?.name) majorsByName.set(String(major.name), major);
    }

    for (const major of allMajors) {
      const terms = this.collectMajorTerms({ majorName: major.name, majorCategory: major.category });
      if (terms.some(term => this.majorTermMatchesAny(term, targetTerms))) {
        this.addMajorToTargetIndex(major, expandedTerms, relatedCategories, majorsByCode, majorsByName);
      }
    }

    const seedCategories = new Set(relatedCategories);
    if (seedCategories.size > 0) {
      for (const major of allMajors) {
        const categoryTerms = this.normalizeMajorTerms(major?.category).filter(term => this.isUsefulMajorTerm(term));
        if (categoryTerms.some(term => seedCategories.has(term))) {
          for (const term of this.collectMajorTerms({ majorName: major?.name, majorCategory: major?.category })) {
            expandedTerms.add(term);
          }
        }
      }
    }

    return { targetTerms, expandedTerms, relatedCategories };
  }

  private addMajorToTargetIndex(
    major: any,
    expandedTerms: Set<string>,
    relatedCategories: Set<string>,
    majorsByCode: Map<string, any>,
    majorsByName: Map<string, any>,
  ): void {
    for (const term of this.collectMajorTerms({ majorName: major?.name, majorCategory: major?.category })) {
      expandedTerms.add(term);
    }
    for (const term of this.normalizeMajorTerms(major?.category)) {
      if (this.isUsefulMajorTerm(term)) relatedCategories.add(term);
    }

    for (const related of this.parseRelatedMajorValues(major?.relatedMajors)) {
      const relatedMajor = majorsByCode.get(related) || majorsByName.get(related);
      if (!relatedMajor) continue;
      for (const term of this.collectMajorTerms({ majorName: relatedMajor.name, majorCategory: relatedMajor.category })) {
        expandedTerms.add(term);
      }
      for (const term of this.normalizeMajorTerms(relatedMajor.category)) {
        if (this.isUsefulMajorTerm(term)) relatedCategories.add(term);
      }
    }
  }

  private matchesTargetMajor(item: TargetMajorCandidate, index: TargetMajorIndex): boolean {
    const terms = this.collectMajorTerms(item);
    if (terms.length === 0) return false;

    for (const term of terms) {
      if (index.expandedTerms.has(term)) return true;
      if (this.majorTermMatchesAny(term, index.expandedTerms)) return true;
    }

    const categoryTerms = this.normalizeMajorTerms(item.majorCategory);
    return categoryTerms.some(term => index.relatedCategories.has(term));
  }

  private collectMajorTerms(item: Partial<TargetMajorCandidate>): string[] {
    const useGroupFields = this.shouldUseMajorGroupMajors(item);
    const groupMajors = useGroupFields && Array.isArray(item.majorGroupMajors)
      ? item.majorGroupMajors
      : [];
    const values = [
      item.majorName,
      item.majorCategory,
      ...(useGroupFields ? [item.majorGroup, item.majorGroupName, ...groupMajors] : []),
    ];
    const terms = values.flatMap(value => this.normalizeMajorTerms(value));
    return Array.from(new Set(terms.filter(term => this.isUsefulMajorTerm(term))));
  }

  private shouldUseMajorGroupMajors(item: Partial<TargetMajorCandidate>): boolean {
    const name = String(item.majorName || '').trim();
    if (!name) return true;
    return /专业组|院校专业组|第\d+组|组$/.test(name);
  }

  private normalizeMajorTerms(value: unknown): string[] {
    const raw = String(value || '').trim();
    if (!raw) return [];
    const withoutParen = raw.replace(/[（(][^）)]*[）)]/g, '');
    const withoutNoise = withoutParen.replace(/中外合作办学|中外合作|合作办学|联合培养|校企合作|国际项目|双学位项目|实验班|试验班|卓越班|拔尖班|基地班|创新班|普通类|师范类|师范|方向/g, '');
    const withoutSuffix = withoutNoise.replace(/(专业|类)$/g, '');
    return [raw, withoutParen, withoutNoise, withoutSuffix]
      .map(text => this.normalizeMajorTerm(text))
      .filter(Boolean)
      .filter((term, index, arr) => arr.indexOf(term) === index);
  }

  private normalizeMajorTerm(value: unknown): string {
    return String(value || '')
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[（(][^）)]*[）)]/g, '')
      .replace(/[\s·・,，、/\|;；:：\-—_（）()【】\[\]{}<>《》]/g, '')
      .replace(/[^0-9a-z一-龥]/g, '')
      .trim();
  }

  private isUsefulMajorTerm(term: string): boolean {
    return term.length >= 2 && !GENERIC_TARGET_MAJOR_TERMS.has(term);
  }

  private majorTermMatchesAny(term: string, candidates: Set<string>): boolean {
    for (const candidate of candidates) {
      if (this.areMajorTermsRelated(term, candidate)) return true;
    }
    return false;
  }

  private areMajorTermsRelated(a: string, b: string): boolean {
    if (!a || !b) return false;
    if (a === b) return true;
    if (!this.isUsefulMajorTerm(b)) return false;
    return a.length > b.length && a.includes(b);
  }

  private parseRelatedMajorValues(value: unknown): string[] {
    if (!value) return [];
    if (Array.isArray(value)) return value.map(item => String(item || '').trim()).filter(Boolean);
    if (typeof value === 'string') {
      try {
        const parsed = JSON.parse(value);
        if (Array.isArray(parsed)) return parsed.map(item => String(item || '').trim()).filter(Boolean);
      } catch {
        return value.split(/[、,，;；\s]+/).map(item => item.trim()).filter(Boolean);
      }
    }
    return [];
  }

  /**
   * 综合评分排序 — 核心排序算法
   *
   * 三种策略的权重：
   * - rank（性格推荐）: rankProximity × 0.5 + employmentQuality × 0.3 + hollandMatch × 0.2
   * - employment（就业推荐）: rankProximity × 0.3 + employmentQuality × 0.5 + hollandMatch × 0.2
   * - comprehensive（综合推荐）: rankProximity × 0.7 + employmentQuality × 0.2 + hollandMatch × 0.1
   *
   * 所有策略都会乘以 majorCategoryMultiplier，employment 策略下乘数放大为 1.8 次方
   */
  private sortByComprehensiveScore<T extends {
    collegeName: string;
    majorName: string;
    avgRank: number;
    avgScore: number | null;
    matchScore?: number;
    collegeLevel?: string;
    categoryMultiplier?: number;
  }>(
    items: T[],
    userRank: number,
    hollandPreferences?: Map<string, number>,
    hollandCode?: string,
    salaryMap?: Map<string, { salary: number; employmentRate: number }>,
    strategy: 'rank' | 'employment' | 'comprehensive' = 'comprehensive',
  ): T[] {
    if (items.length === 0) return items;

    const keywordTypeMap = hollandPreferences ? this.getKeywordTypeMap() : null;

    // 根据策略选择权重 — 三种模式使用完全不同的排序逻辑
    // 注意：这里只是默认权重，不同模式会在计算 finalScore 时用完全不同的公式

    // 预计算薪资范围用于归一化
    const salaries = items.map(i => salaryMap?.get(i.majorName)?.salary || 0).filter(s => s > 0);
    const maxSalary = Math.max(...salaries, 1);
    const minSalary = Math.min(...salaries, 0);

    const itemsWithScore = items.map(item => {
      // 1. 位次接近度 (0-100): 用户位次和专业录取位次的接近程度
      const rankDiff = Math.abs(item.avgRank - userRank);
      const rankProximity = Math.max(0, 100 - (rankDiff / userRank) * 100);

      // 2. 就业质量 (0-100): 综合院校排名 + 专业薪资
      const college = this.getCollegeFromCache(item.collegeName);
      const rankScore = college?.rankScore ?? 9999;

      // 院校排名分 (0-50)
      const collegeScore = rankScore <= 100 ? Math.max(0, 50 - rankScore * 0.5) :
                           rankScore < 9999 ? Math.max(5, 25 - Math.log10(rankScore) * 5) : 2;

      // 专业薪资分 (0-50)
      const majorSalary = salaryMap?.get(item.majorName)?.salary || 0;
      const salaryScore = majorSalary > 0 ?
        Math.max(0, Math.min(50, ((majorSalary - minSalary) / (maxSalary - minSalary || 1)) * 50)) : 25;

      const employmentQuality = collegeScore + salaryScore;

      // 3. 性格匹配度 (0-100): 霍兰德匹配分数
      let hollandMatch = 0;
      if (hollandPreferences && keywordTypeMap) {
        const searchText = `${item.majorName}`.toLowerCase();
        for (const [keyword, weight] of hollandPreferences.entries()) {
          if (searchText.includes(keyword.toLowerCase())) {
            hollandMatch += weight;
          }
        }
        hollandMatch = Math.min(100, hollandMatch * 20);
      } else {
        // 无用户霍兰德数据时，基于专业名称匹配所有霍兰德类型的关键词，给一个基础匹配度
        const searchText = `${item.majorName}`.toLowerCase();
        const defaultHollandMap: Record<string, string[]> = {
          R: ['机械', '电气', '计算机', '软件', '土木', '建筑', '工程', '自动化', '电子', '信息', '材料', '能源', '动力', '测控', '车辆', '航空', '航天', '船舶', '兵器', '核'],
          I: ['数学', '物理', '化学', '生物', '医学', '药学', '基础医学', '临床', '口腔', '心理学', '统计', '精算', '天文', '地理', '环境', '生态'],
          A: ['文学', '艺术', '设计', '音乐', '舞蹈', '戏剧', '影视', '动画', '美术', '摄影', '新闻', '传播', '广告', '编导', '播音', '主持', '表演'],
          S: ['教育', '法学', '社会', '心理', '公共管理', '政治', '马克思主义', '哲学', '历史', '人类学', '民族学', '社会工作', '思想政治'],
          E: ['经济', '管理', '工商', '金融', '会计', '审计', '贸易', '商务', '营销', '人力资源', '物流', '供应链', '电商', '旅游', '酒店'],
          C: ['会计', '财务', '审计', '档案', '图书馆', '信息管理', '数据', '统计', '税务', '保险', '行政', '文秘', '编辑', '出版'],
        };
        let matchCount = 0;
        for (const [, keywords] of Object.entries(defaultHollandMap)) {
          for (const keyword of keywords) {
            if (searchText.includes(keyword)) {
              matchCount++;
            }
          }
        }
        // 匹配到关键词越多分越高（每个关键词15分，最多100分）
        hollandMatch = Math.min(100, matchCount * 15);
      }

      // 专业类别乘数：不同策略使用完全不同的排序逻辑
      const baseMultiplier = item.categoryMultiplier ?? this.getMajorCategoryMultiplier(item.majorName);
      let multiplier: number;
      switch (strategy) {
        case 'employment':
          // 就业优先：乘数影响最大（^2.5），让好就业的专业大幅靠前
          multiplier = Math.pow(baseMultiplier, 2.5);
          break;
        case 'rank':
          // 性格推荐：乘数反向（^0.3），抑制就业因素，让性格匹配主导
          multiplier = Math.pow(baseMultiplier, 0.3);
          break;
        case 'comprehensive':
        default:
          // 综合推荐：乘数中等（^1.0）
          multiplier = Math.pow(baseMultiplier, 1.0);
          break;
      }

      // 综合评分：三种模式使用完全不同的公式
      let finalScore: number;
      const jitter = (Math.random() - 0.5) * 0.03; // ±1.5%随机扰动，帮助同分专业排序
      switch (strategy) {
        case 'rank':
          // 性格推荐：hollandMatch 为主（85%），位次接近度为辅（15%）
          finalScore = hollandMatch * 0.85 + rankProximity * 0.15;
          finalScore *= multiplier; // 乘数^0.3，轻微影响
          finalScore *= (1 + jitter);
          break;
        case 'employment':
          // 就业优先：就业质量为主（占60%），位次接近度为辅（20%），性格匹配为辅（20%），乘数^2.5放大
          finalScore = (employmentQuality * 0.6 + rankProximity * 0.2 + hollandMatch * 0.2) * multiplier;
          finalScore *= (1 + jitter);
          break;
        case 'comprehensive':
        default:
          // 综合推荐：位次接近度为主（70%），就业和性格为辅
          finalScore = rankProximity * 0.7 + employmentQuality * 0.15 + hollandMatch * 0.15;
          finalScore *= multiplier;
          finalScore *= (1 + jitter);
          break;
      }

      return { item, finalScore, rankProximity, employmentQuality, hollandMatch };
    });

    // 按综合评分降序排序
    itemsWithScore.sort((a, b) => b.finalScore - a.finalScore);

    return itemsWithScore.map(x => {
      (x.item as any).matchScore = Math.round(x.hollandMatch);
      (x.item as any).maxMatchScore = 100;
      return x.item;
    });
  }

  /**
   * 院校优先排序：按院校排名分数升序（排名越小越好）
   */
  private sortByCollegeRank<T extends { collegeName: string; majorGroup?: string; matchScore?: number }>(items: T[]): T[] {
    return [...items].sort((a, b) => {
      const aCollege = this.getCollegeFromCache(a.collegeName);
      const bCollege = this.getCollegeFromCache(b.collegeName);
      const aRank = aCollege?.rankScore ?? 9999;
      const bRank = bCollege?.rankScore ?? 9999;
      return aRank - bRank;
    });
  }

  /**
   * 稳定院校优先排序：先按院校排名分组，组内保持原有顺序（即次排序的结果）
   * 用途：院校优先(主) + 性格推荐/就业优先/综合推荐(次)
   */
  private stableSortByCollegeRank<T extends { collegeName: string }>(items: T[]): T[] {
    // 按院校排名分组，保持组内原有顺序
    const groups = new Map<string, T[]>();
    const groupOrder: string[] = [];

    for (const item of items) {
      const college = this.getCollegeFromCache(item.collegeName);
      const rankScore = college?.rankScore ?? 9999;
      // 用排名分数作为分组key，排名越小越靠前
      const key = String(rankScore).padStart(6, '0') + '|' + item.collegeName;
      if (!groups.has(key)) {
        groups.set(key, []);
        groupOrder.push(key);
      }
      groups.get(key)!.push(item);
    }

    // 按院校排名排序分组key
    groupOrder.sort((a, b) => a.localeCompare(b));

    // 展平：院校排名高的组在前，组内保持原有顺序
    return groupOrder.flatMap(key => groups.get(key)!);
  }

  /**
   * 稳定专业优先排序：先按目标专业匹配分组，组内保持原有顺序（即次排序的结果）
   * 用途：专业优先(主) + 性格推荐/就业优先/综合推荐(次)
   */
  private stableSortByMajorMatch<T extends { majorName: string; majorGroupMajors?: string[] }>(
    items: T[],
    targetMajors?: string[],
  ): T[] {
    const targetSet = new Set(targetMajors || []);
    const targetStrippedSet = new Set((targetMajors || []).map(t => t.replace(/[\(（].*$/, '').trim()));

    // 匹配目标专业的排前面，不匹配的排后面，组内保持原有顺序
    const matching: T[] = [];
    const nonMatching: T[] = [];

    for (const item of items) {
      const strippedName = item.majorName.replace(/[\(（].*$/, '').trim();
      const isMatch = targetSet.has(item.majorName) || targetStrippedSet.has(strippedName) ||
        (item.majorGroupMajors && item.majorGroupMajors.some(m => {
          const s = m.replace(/[\(（].*$/, '').trim();
          return targetSet.has(m) || targetStrippedSet.has(s);
        }));
      if (isMatch) {
        matching.push(item);
      } else {
        nonMatching.push(item);
      }
    }

    // 匹配的在前，不匹配的在后，组内保持原有顺序
    return [...matching, ...nonMatching];
  }

  /**
   * 专业优先排序：按目标专业匹配度排序，其次按薪资排序
   */
  private sortByMajorMatch<T extends { majorName: string; majorGroupMajors?: string[]; matchScore?: number }>(
    items: T[],
    targetMajors?: string[],
  ): T[] {
    const targetSet = new Set(targetMajors || []);
    return [...items].sort((a, b) => {
      // 先按目标专业匹配（支持模糊匹配）
      const aMatch = this.isMajorFuzzyMatch(a.majorName, targetSet) ? 1 : 0;
      const bMatch = this.isMajorFuzzyMatch(b.majorName, targetSet) ? 1 : 0;
      if (aMatch !== bMatch) return bMatch - aMatch;

      // 再按霍兰德匹配度
      const aScore = a.matchScore ?? 0;
      const bScore = b.matchScore ?? 0;
      return bScore - aScore;
    });
  }

  /**
   * 专业名称模糊匹配：两边都去掉括号后缀再比较
   * "数学与应用数学（师范）" → 匹配 "数学与应用数学（师范类）"
   * "动漫制作技术（UI/UE方向）" → 匹配 "动漫制作技术"
   */
  private isMajorFuzzyMatch(majorName: string, targetSet: Set<string>): boolean {
    if (targetSet.has(majorName)) return true;
    const strippedMajor = majorName.replace(/[\(（].*$/, '').trim();
    // 检查目标集合中是否有去掉括号后能匹配的
    for (const target of targetSet) {
      const strippedTarget = target.replace(/[\(（].*$/, '').trim();
      if (strippedTarget === strippedMajor) return true;
    }
    return false;
  }

  /**
   * 检查用户的选科是否满足专业组的选科要求
   * @param userSubjects 用户选科列表，如 ["物理", "化学", "生物"]
   * @param selectionRequirement 专业组选科要求，如 "物理,化学" 或 "不限"
   * @returns 是否满足
   */
  checkSelectionMatch(userSubjects: string[], selectionRequirement: string | null): boolean {
    const requirement = this.normalizeSelectionText(selectionRequirement);
    if (!requirement || /不限|不提|无要求|不限选考|科目不限/.test(requirement)) {
      return true;
    }

    const userSet = new Set((userSubjects || []).map((subject) => this.normalizeSubjectName(subject)).filter(Boolean));
    if (userSet.size === 0) return false;

    const compactRequirement = requirement.replace(/\s+/g, '');
    if (/首选|再选/.test(compactRequirement)) {
      const parts = compactRequirement.split(/再选(?:科目)?(?:要求)?[:：]?/);
      const primaryPart = parts[0] || '';
      const secondaryPart = parts.slice(1).join('再选');
      return (
        this.matchesSelectionSegment(primaryPart, userSet) &&
        this.matchesSelectionSegment(secondaryPart, userSet)
      );
    }

    return this.matchesSelectionSegment(compactRequirement, userSet);
  }

  private normalizeSelectionText(value: string | null | undefined): string {
    return String(value || '')
      .replace(/\u00a0/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  private normalizeSubjectName(value: string | null | undefined): string {
    const text = String(value || '').replace(/\s+/g, '').trim();
    if (!text) return '';
    if (text.includes('思想政治') || text.includes('政治')) return '政治';
    if (text.includes('物理')) return '物理';
    if (text.includes('化学')) return '化学';
    if (text.includes('生物')) return '生物';
    if (text.includes('历史')) return '历史';
    if (text.includes('地理')) return '地理';
    if (text.includes('技术')) return '技术';
    return text;
  }

  private extractSelectionSubjects(text: string): string[] {
    const matches = text.match(/思想政治|通用技术|信息技术|物理|化学|生物|政治|历史|地理|技术/g) || [];
    const subjects = matches
      .map((subject) => this.normalizeSubjectName(subject))
      .filter(Boolean);
    return Array.from(new Set(subjects));
  }

  private matchesSelectionSegment(segment: string, userSet: Set<string>): boolean {
    if (!segment || /不限|不提|无要求|不限选考|科目不限/.test(segment)) return true;
    const subjects = this.extractSelectionSubjects(segment);
    if (subjects.length === 0) return false;
    const hasEitherIntent = /或|任选|任[一1]门|其中[一1]门|至少.*[一1]门|选考.*[一1]门/.test(segment);
    return hasEitherIntent
      ? subjects.some((subject) => userSet.has(subject))
      : subjects.every((subject) => userSet.has(subject));
  }

  private normalizeUserSubjects(userSubjects: string[], subjectType?: string | null): string[] {
    const subjects = new Set(
      (userSubjects || [])
        .map((subject) => this.normalizeSubjectName(subject))
        .filter(Boolean),
    );
    const normalizedSubjectType = this.normalizeSubjectName(subjectType);
    if (normalizedSubjectType === '物理' || normalizedSubjectType === '历史') {
      subjects.add(normalizedSubjectType);
    }
    return Array.from(subjects);
  }

  private parseUserSubjectList(value: unknown): string[] {
    if (value === null || value === undefined || value === '') return [];
    let raw: unknown = value;
    if (typeof value === 'string') {
      try {
        raw = JSON.parse(value);
      } catch {
        raw = value.split(/[,，、\/|]/).map((item) => item.trim());
      }
    }
    if (!Array.isArray(raw)) return [];
    return raw.map((item) => String(item || '').trim()).filter(Boolean);
  }

  private async resolveUserSubjectsFromProfile(userId?: number, subjectType?: string | null): Promise<string[]> {
    if (!userId) return [];
    const rows = await this.prisma.$queryRawUnsafe<Array<{ selectedSubjects: unknown; firstSubject: string | null }>>(
      `SELECT selectedSubjects, firstSubject
       FROM score_profiles
       WHERE userId = ?
       ORDER BY lockedAt DESC, createdAt DESC, id DESC
       LIMIT 1`,
      Number(userId),
    );
    const profile = rows[0];
    let subjects = [
      ...this.parseUserSubjectList(profile?.selectedSubjects),
      ...(profile?.firstSubject ? [profile.firstSubject] : []),
    ];

    if (subjects.length === 0) {
      const userRows = await this.prisma.$queryRawUnsafe<Array<{ selectedSubjects: unknown; firstSubject: string | null }>>(
        'SELECT selectedSubjects, firstSubject FROM users WHERE id = ? LIMIT 1',
        Number(userId),
      );
      const user = userRows[0];
      subjects = [
        ...this.parseUserSubjectList(user?.selectedSubjects),
        ...(user?.firstSubject ? [user.firstSubject] : []),
      ];
    }

    return this.normalizeUserSubjects(subjects, subjectType);
  }

  private applySelectionRequirementFilterToResult(result: RecommendResult, userSubjects: string[]): RecommendResult {
    result.rush = this.filterBySelectionRequirement(result.rush, userSubjects);
    result.stable = this.filterBySelectionRequirement(result.stable, userSubjects);
    result.safe = this.filterBySelectionRequirement(result.safe, userSubjects);
    if (Array.isArray(result.bottom)) {
      result.bottom = this.filterBySelectionRequirement(result.bottom, userSubjects);
    }
    this.refreshRecommendMetaTotals(result);
    return result;
  }

  /**
   * 过滤专业组推荐结果，只保留用户选科满足的组
   */
  filterBySelectionRequirement<T extends { selectionRequirement?: string | null }>(
    items: T[],
    userSubjects: string[],
  ): T[] {
    if (!userSubjects || userSubjects.length === 0) return items;
    return items.filter(item => this.checkSelectionMatch(userSubjects, item.selectionRequirement ?? null));
  }
}

