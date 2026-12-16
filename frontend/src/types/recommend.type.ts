export type GenderFitLevel = 'preferred' | 'neutral' | 'caution' | 'hard-block';

export interface GenderFitEvidence {
  level: GenderFitLevel;
  label: string;
  reason: string;
  sources: string[];
  weight: number;
}

/** 推荐单项（按单个专业推荐，专业组信息作为附带显示） */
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
  avgRank: number;
  avgScore: number;
  admissionProbability?: number; // 综合上岸概率（0-100）
  strictestAdmissionProbability?: number; // 最严年概率（0-100）
  yearCount: number;
  latestYear: number;
  referenceYear?: number;
  planYear?: number;
  riskLevel: '冲' | '稳' | '保' | '垫底';
  matchScore?: number;  // 性格匹配度分数（0-100）
  maxMatchScore?: number;  // 最大匹配分数
  matchDetails?: {            // 匹配详情
    userHollandCode: string;  // 用户的霍兰德代码
    majorHollandCode: string; // 专业的霍兰德代码
    matchedTypes: string[];   // 匹配的类型（中文名）
    matchPercentage: number;  // 匹配百分比
  };

  // 专业组信息（附带显示）
  majorGroup?: string;         // 所属专业组代码
  majorGroupName?: string;     // 专业组显示名称，如"第01组(物理+化学)"
  majorGroupMajors?: string[]; // 同组其他专业
  majorGroupMajorsCount?: number; // 服务端瘦身后保留的同组专业总数
  groupAvgRank?: number | null;
  groupAvgScore?: number | null;
  referenceBasis?: 'major' | 'group_fallback';
  selectionRequirement?: string | null;
  rawBatchName?: string | null;
  batchCategory?: string | null;
  genderRequirement?: string | null;
  genderFitEvidence?: GenderFitEvidence;
  admissionRemark?: string | null;
  advisoryNote?: string | null;
  heightRequirement?: string | null;
  colorVisionRequirement?: string | null;
  physicalExamTip?: string | null;
  physicalRestrictionWarnings?: string[];
  physicalRestrictionExcluded?: boolean;

  // 保研
  postgradRate?: number;      // 保研率（百分比）
  hasPostgradQualification?: boolean; // 有保研资格但没有保研率数据时用于展示“可保研”

  // 详情跳转
  collegeId?: number;
  majorId?: number;
  collegeDesc?: string;
  majorDesc?: string;
  isSpecialMajor?: boolean;        // 是否特色专业
  collegeReviewSummary?: string;   // 院校评价摘要

  // 兼容旧字段
  isGroup?: boolean;
  totalMajors?: number;
  majorNames?: string[];
}

/** /api/recommend/generate 返回结构 */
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
  };
}

/** /api/recommend/by-college 返回结构 */
export interface ByCollegeResult {
  college: {
    id: number;
    name: string;
    city: string;
    level: string;
    nature: string;
    is985: boolean;
    is211: boolean;
    isDoubleFirstClass: boolean;
  };
  rush: RecommendationItem[];
  stable: RecommendationItem[];
  safe: RecommendationItem[];
}

/** 通用接口响应 */
export interface ApiResponse<T> {
  code: number;
  message: string;
  data: T;
}

export type ApplicationLevel = '本科' | '专科' | '全部';
export type BatchCategory = 'regular' | 'early' | 'special' | 'junior' | 'art_sports' | 'other' | 'unknown' | 'all';

/** 推荐请求参数 */
export interface GenerateRecommendParams {
  province: string;
  admissionCategory?: string;
  subjectType: string;
  applicationLevel?: ApplicationLevel;
  batchCategory?: BatchCategory;
  gender?: '男' | '女';
  heightCm?: number | null;
  hasColorBlindness?: boolean | null;
  hasColorWeakness?: boolean | null;
  medicalRestrictionNotes?: string | null;
  subjectScores?: Record<string, number | null>;
  rank?: number;
  score?: number;
  limit?: number;
  scoreRange?: number;
  userSubjects?: string[];
  useHolland?: boolean;
  sortStrategy?: 'rank' | 'employment' | 'comprehensive';
  regionPreference?: string[];
  regionPreferenceMode?: 'soft' | 'hard';
  collegePreference?: string[];
  tuitionPreference?: string;
  targetMajors?: string[];
  priorityStrategy?: string;
  requirePostgrad?: boolean;
}

/** 按院校推荐请求参数 */
export interface ByCollegeRecommendParams extends GenerateRecommendParams {
  collegeName: string;
  rank: number;
}
