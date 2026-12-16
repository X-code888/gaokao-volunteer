/** API响应格式 */
export interface ApiResponse<T> {
  code: number;
  message: string;
  data: T;
}

export type GenderFitLevel = 'preferred' | 'neutral' | 'caution' | 'hard-block';

export interface GenderFitEvidence {
  level: GenderFitLevel;
  label: string;
  reason: string;
  sources: string[];
  weight: number;
}

export interface MajorDetail {
  majorName: string;
  majorId?: number;
  majorDesc?: string;
  majorCategory?: string;
  majorDegree?: string;
  averageSalary?: number;
  employmentRate?: number;
}

/** 报告章节 */
export interface ReportSection {
  title: string;
  content: string;
}

/** 志愿表条目 */
export interface VolunteerEntry {
  order: number;
  type: '冲' | '稳' | '保';
  collegeName: string;
  majorGroup?: string;
  groupName?: string;
  rawBatchName?: string | null;
  batchCategory?: string | null;
  genderRequirement?: string | null;
  genderFitEvidence?: GenderFitEvidence;
  admissionRemark?: string | null;
  advisoryNote?: string | null;
  heightRequirement?: string | null;
  colorVisionRequirement?: string | null;
  physicalExamTip?: string | null;
  majors: string[];
  allGroupMajors?: string[];
  majorDetails?: MajorDetail[];
  adjustment: boolean | null;
  avgRank: number;
  avgScore: number;
  admissionProbability?: number;
  strictestAdmissionProbability?: number;
  collegeCity?: string;
  collegeLevel?: string;
  collegeNature?: string;
  is985?: boolean;
  is211?: boolean;
  isDoubleFirstClass?: boolean;
  majorCategory?: string;
  majorDegree?: string;
  averageSalary?: number;
  employmentRate?: number;
  postgradRate?: number;
  collegeDesc?: string;
  majorDesc?: string;
  source?: string;
  selectionBasis?: unknown;
  decision?: string;
  riskWarnings?: string[];
  selectedByUser?: boolean;
  refillSource?: string;
  refillReason?: string;
  relaxationUsed?: string;
  refillWarning?: string;
  highlightMajors?: string[];
}

export type QualityReadiness = 'ready' | 'needs-review' | 'insufficient' | 'failed' | 'needs-recheck';

export interface QualityIssue {
  code: string;
  severity: 'blocking' | 'warning';
  message: string;
  entryOrder?: number;
  entryKey?: string;
}

export interface QualityGateResult {
  readiness: QualityReadiness;
  blockingIssues: QualityIssue[];
  warningIssues: QualityIssue[];
  approvedEntryKeys: string[];
  rejectedEntryKeys: string[];
  confidenceSummary: string;
  checkedAt: string;
}

/** 志愿表结果 */
export interface VolunteerTableResult {
  province: string;
  admissionCategory?: string | null;
  applicationLevel?: string;
  batchCategory?: string;
  gender?: string | null;
  subjectType: string;
  userRank: number;
  userScore?: number;
  subjectScores?: Record<string, number>;
  policy: {
    mode: string;
    examMode: string;
    volunteers: number;
    majorsPerVolunteer: number;
    adjustment: boolean;
  };
  allocation: { rush: number; stable: number; safe: number; total: number };
  entries: VolunteerEntry[];
  warnings: string[];
  summary: string;
  manualEdited?: boolean;
  saveStatus?: 'ready' | 'manual-review';
  fixedIssues?: unknown[];
  bucketFallbacks?: unknown[];
  qualityGate?: QualityGateResult;
  completion?: {
    required: number;
    actual: number;
    missing: number;
    missingByType: { rush: number; stable: number; safe: number };
    inputOptions?: number;
    uniqueCandidates?: number;
    rejectedCount?: number;
    blockedReasons?: string[];
    analyzedOptionKeys?: string[];
    rejectedOptionKeys?: string[];
  };
}

/** 已保存志愿表摘要 */
export interface VolunteerTableSummary {
  id: number;
  createdAt: string;
  province: string;
  admissionCategory?: string | null;
  subjectType: string;
  applicationLevel?: string;
  batchCategory?: string;
  gender?: string | null;
  rank: number;
  score?: number;
  subjectScores?: Record<string, number>;
  entriesCount: number;
}

/** 已保存志愿表详情 */
export interface SavedVolunteerTableDetail {
  id: number;
  createdAt: string;
  province: string;
  admissionCategory?: string | null;
  subjectType: string;
  applicationLevel?: string;
  batchCategory?: string;
  gender?: string | null;
  rank: number;
  score?: number;
  subjectScores?: Record<string, number>;
  volunteerTable: VolunteerTableResult | null;
  reportMarkdown?: string | null;
  reportSections?: ReportSection[] | null;
  reportSnapshotSavedAt?: string | null;
}

/** 保存/更新志愿表请求 */
export interface SaveVolunteerTablePayload {
  province: string;
  admissionCategory?: string;
  subjectType: string;
  applicationLevel?: string;
  batchCategory?: string;
  gender?: '男' | '女';
  rank: number;
  score?: number;
  subjectScores?: Record<string, number>;
  volunteerTable: VolunteerTableResult;
  reportMarkdown?: string;
  reportSections?: ReportSection[];
  reportSnapshotSavedAt?: string;
}

/** 保存/更新志愿表结果 */
export interface SaveVolunteerTableResult {
  id: number;
  savedAt?: string;
  updatedAt?: string;
}

export interface VolunteerTableRecheckResult {
  volunteerTable: VolunteerTableResult;
  qualityGate: QualityGateResult;
}

/** 专家报告响应 */
export interface ExpertReportData {
  reportId: number;
  content: string;
  sections: ReportSection[];
  createdAt: string;
  volunteerTable?: VolunteerTableResult;
  qualityGate?: QualityGateResult;
}

/** 推荐项（请求参数） */
export interface RecommendationParam {
  collegeName: string;
  majorName: string;
  minRank?: number;
  minScore?: number;
  avgRank?: number;
  avgScore?: number;
  riskLevel?: string;
  admissionProbability?: number;
  strictestAdmissionProbability?: number;
  yearData?: Array<{ year: number; minRank: number; minScore?: number }>;
  latestYear?: number | null;
  majorGroup?: string;
  majorGroupMajors?: string[];
  majorDetails?: MajorDetail[];
  majorGroupName?: string;
  rawBatchName?: string | null;
  batchCategory?: string | null;
  genderRequirement?: string | null;
  genderFitEvidence?: GenderFitEvidence;
  admissionRemark?: string | null;
  advisoryNote?: string | null;
  heightRequirement?: string | null;
  colorVisionRequirement?: string | null;
  physicalExamTip?: string | null;
  collegeDesc?: string;
  majorDesc?: string;
  majorCategory?: string;
  majorDegree?: string;
  averageSalary?: number;
  employmentRate?: number;
  postgradRate?: number;
  source?: string;
  selectionBasis?: unknown;
  decision?: string;
  riskWarnings?: string[];
  selectedByUser?: boolean;
  refillSource?: string;
  refillReason?: string;
  relaxationUsed?: string;
  refillWarning?: string;
}

/** 用户偏好参数 */
export interface UserPreferencesParam {
  regionPreference?: string[];
  collegePreference?: string[];
  tuitionPreference?: string;
  targetMajors?: string[];
  priorityStrategy?: string;
  graduationPlan?: string[];
  familyCondition?: string;
  additionalRequirements?: string;
}

/** 专家报告请求参数 */
export interface ExpertReportParams {
  province: string;
  admissionCategory?: string;
  subjectType: string;
  applicationLevel?: '本科' | '专科' | '全部';
  batchCategory?: 'regular' | 'early' | 'special' | 'junior' | 'art_sports' | 'other' | 'unknown' | 'all';
  gender?: '男' | '女';
  heightCm?: number | null;
  hasColorBlindness?: boolean | null;
  hasColorWeakness?: boolean | null;
  medicalRestrictionNotes?: string | null;
  rank: number;
  score?: number;
  subjectScores?: Record<string, number>;
  recommendations?: RecommendationParam[];
  hollandCode?: string;
  hollandScores?: Record<string, number>;
  reportMode?: 'selection-analysis' | 'volunteer-table';
  preferences?: UserPreferencesParam;
  sortStrategy?: 'college-first' | 'major-first';
  subSortStrategy?: 'personality' | 'employment' | 'comprehensive';
  excludeOptionKeys?: string[];
  resumeVolunteerTable?: VolunteerTableResult;
  forceFill?: boolean;
}

export interface VolunteerBlacklistItem {
  id: number;
  province: string;
  admissionCategory?: string | null;
  subjectType: string;
  applicationLevel?: string | null;
  batchCategory?: string | null;
  gender?: string | null;
  collegeName: string;
  majorName?: string | null;
  majorGroup?: string | null;
  groupName?: string | null;
  majorGroupMajors: string[];
  optionKey: string;
  reason?: string | null;
  createdAt: string;
}

export interface AddVolunteerBlacklistPayload {
  province: string;
  admissionCategory?: string;
  subjectType: string;
  applicationLevel?: string;
  batchCategory?: string;
  gender?: '男' | '女';
  collegeName: string;
  majorName?: string;
  majorGroup?: string;
  groupName?: string;
  majorGroupMajors?: string[];
  reason?: string;
}

export interface VolunteerTableSupplementParams extends ExpertReportParams {
  currentVolunteerTable: VolunteerTableResult;
  analyzedRecommendations?: RecommendationParam[];
  rejectedOptionKeys?: string[];
}

/** 专家对话响应 */
export interface ExpertChatData {
  sessionId: string;
  reply: string;
  suggestions?: string[];
}

/** 专家对话请求参数 */
export interface ExpertChatParams {
  message: string;
  sessionId?: string;
  context?: {
    province?: string;
    subjectType?: string;
    applicationLevel?: string;
    batchCategory?: string;
    gender?: string;
    heightCm?: number | null;
    hasColorBlindness?: boolean | null;
    hasColorWeakness?: boolean | null;
    medicalRestrictionNotes?: string | null;
    rank?: number;
    score?: number;
    subjectScores?: Record<string, number>;
    hollandCode?: string;
    familyCondition?: string;
    targetMajors?: string[];
    regionPreference?: string[];
    reportMode?: string;
    volunteerTableSummary?: string;
  };
  hollandCode?: string;
  hollandScores?: Record<string, number>;
  reportContent?: string;
  recommendations?: RecommendationParam[];
}

/** 对话消息 */
export interface ChatMessage {
  role: 'user' | 'assistant';
  content: string;
  createdAt?: string;
  suggestions?: string[];
}
