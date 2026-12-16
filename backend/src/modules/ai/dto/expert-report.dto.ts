import { IsNotEmpty, IsString, IsInt, Min, Max, IsOptional, IsArray, IsObject, ValidateNested, IsIn, IsNumber, IsBoolean, ValidateIf, Length } from 'class-validator';
import { Type } from 'class-transformer';
import type { GenderFitEvidence } from '../knowledge/gender-source-audit';

export class RecommendationItemDto {
  @IsString()
  collegeName!: string;

  @IsString()
  majorName!: string;

  @IsOptional()
  @IsInt()
  minRank?: number;

  @IsOptional()
  @IsInt()
  minScore?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  avgRank?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  avgScore?: number;

  @IsOptional()
  @IsString()
  riskLevel?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  admissionProbability?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  strictestAdmissionProbability?: number;

  // Extended fields for enriched data
  @IsOptional()
  @IsString()
  majorGroup?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  majorGroupMajors?: string[];

  @IsOptional()
  @IsArray()
  majorDetails?: any[];

  @IsOptional()
  @IsString()
  majorGroupName?: string;

  @IsOptional()
  @IsString()
  rawBatchName?: string;

  @IsOptional()
  @IsString()
  @IsIn(['regular', 'early', 'special', 'junior', 'art_sports', 'other', 'unknown', 'all'])
  batchCategory?: string;

  @IsOptional()
  @IsString()
  @IsIn(['male', 'female', 'both', 'unknown'])
  genderRequirement?: string;

  @IsOptional()
  @IsString()
  admissionRemark?: string;

  @IsOptional()
  @IsString()
  advisoryNote?: string;

  @IsOptional()
  @IsString()
  heightRequirement?: string;

  @IsOptional()
  @IsString()
  colorVisionRequirement?: string;

  @IsOptional()
  @IsString()
  physicalExamTip?: string;

  @IsOptional()
  @IsObject()
  genderFitEvidence?: GenderFitEvidence;

  @IsOptional()
  selectionBasis?: any;

  @IsOptional()
  @IsString()
  decision?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  riskWarnings?: string[];

  @IsOptional()
  @IsString()
  source?: string;

  @IsOptional()
  @IsString()
  refillSource?: string;

  @IsOptional()
  @IsString()
  refillReason?: string;

  @IsOptional()
  @IsString()
  relaxationUsed?: string;

  @IsOptional()
  @IsString()
  refillWarning?: string;

  @IsOptional()
  @IsBoolean()
  selectedByUser?: boolean;
}

export class UserPreferencesDto {
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  regionPreference?: string[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  collegePreference?: string[];

  @IsOptional()
  @IsString()
  tuitionPreference?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  targetMajors?: string[];

  @IsOptional()
  @IsString()
  priorityStrategy?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  graduationPlan?: string[];

  @IsOptional()
  @IsString()
  familyCondition?: string; // 普通/中等/较好

  @IsOptional()
  @IsString()
  @Length(0, 500)
  additionalRequirements?: string; // 本次生成的软偏好，不写入用户档案
}

export class ExpertReportDto {
  @IsNotEmpty({ message: '省份不能为空' })
  @IsString({ message: '省份必须为字符串' })
  province!: string;
  @IsOptional()
  @IsString({ message: 'subjectType must be string' })
  subjectType?: string;

  @IsOptional()
  @IsString({ message: 'admissionCategory必须为字符串' })
  @IsIn(['普通类', '艺术类', '体育类', '民族类', '三校生', '其他'], { message: 'admissionCategory必须是普通类、艺术类、体育类、民族类、三校生或其他' })
  admissionCategory?: string;

  @IsOptional()
  @IsString({ message: 'applicationLevel必须为字符串' })
  @IsIn(['本科', '专科', '全部'], { message: 'applicationLevel必须是本科、专科或全部' })
  applicationLevel?: string;

  @IsOptional()
  @IsString({ message: 'batchCategory必须为字符串' })
  @IsIn(['regular', 'early', 'special', 'junior', 'art_sports', 'other', 'unknown', 'all'], { message: 'batchCategory无效' })
  batchCategory?: string;

  @IsOptional()
  @IsString({ message: 'gender必须为字符串' })
  @IsIn(['男', '女'], { message: 'gender必须是男或女' })
  gender?: string;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @Type(() => Number)
  @IsInt({ message: 'heightCm必须为整数' })
  @Min(100, { message: 'heightCm最小为100' })
  @Max(230, { message: 'heightCm最大为230' })
  heightCm?: number | null;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @Type(() => Boolean)
  @IsBoolean({ message: 'hasColorBlindness必须为布尔值' })
  hasColorBlindness?: boolean | null;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @Type(() => Boolean)
  @IsBoolean({ message: 'hasColorWeakness必须为布尔值' })
  hasColorWeakness?: boolean | null;

  @IsOptional()
  @IsString({ message: 'medicalRestrictionNotes必须为字符串' })
  @Length(0, 500, { message: 'medicalRestrictionNotes最大500字' })
  medicalRestrictionNotes?: string | null;

  @IsNotEmpty({ message: '位次不能为空' })
  @Type(() => Number)
  @IsInt({ message: '位次必须为整数' })
  @Min(1, { message: '位次最小为1' })
  rank!: number;
  @IsNotEmpty({ message: 'score is required' })
  @Type(() => Number)
  @IsInt({ message: 'score must be integer' })
  score!: number;

  @IsOptional()
  @IsObject({ message: '各科成绩必须为对象' })
  subjectScores?: Record<string, number>;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => RecommendationItemDto)
  recommendations?: RecommendationItemDto[];
  // Only RecommendPage sessionStorage.selectedItems counts as user-selected.
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => RecommendationItemDto)
  selectedItems?: RecommendationItemDto[];

  @IsOptional()
  @IsString()
  hollandCode?: string;

  @IsOptional()
  @IsObject()
  hollandScores?: Record<string, number>;

  // Report mode: 'selection-analysis' (default) or 'volunteer-table'
  @IsOptional()
  @IsString()
  @IsIn(['selection-analysis', 'volunteer-table'])
  reportMode?: string;

  // User preferences
  @IsOptional()
  @ValidateNested()
  @Type(() => UserPreferencesDto)
  preferences?: UserPreferencesDto;

  // 排序策略（两层排序）
  @IsOptional()
  @IsString()
  @IsIn(['college-first', 'major-first'])
  sortStrategy?: string;  // 第一层：院校优先 / 专业优先

  @IsOptional()
  @IsString()
  @IsIn(['personality', 'employment', 'comprehensive'])
  subSortStrategy?: string;  // 第二层：性格匹配 / 就业前景 / 综合

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  excludeOptionKeys?: string[];

  @IsOptional()
  @IsObject()
  resumeVolunteerTable?: any;

  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  forceFill?: boolean;
}

export class VolunteerTableSupplementDto extends ExpertReportDto {
  @IsOptional()
  @IsObject()
  currentVolunteerTable?: any;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => RecommendationItemDto)
  analyzedRecommendations?: RecommendationItemDto[];

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  rejectedOptionKeys?: string[];
}
