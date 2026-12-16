import { IsNotEmpty, IsString, IsOptional, IsObject, MaxLength, IsArray, ValidateNested, IsInt, IsNumber, IsBoolean } from 'class-validator';
import { Type } from 'class-transformer';
import type { GenderFitEvidence } from '../knowledge/gender-source-audit';

export class ExpertChatRecommendationDto {
  @IsString()
  collegeName!: string;

  @IsString()
  majorName!: string;

  @IsOptional()
  @IsString()
  riskLevel?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  avgRank?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  avgScore?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  minRank?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  minScore?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  admissionProbability?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  strictestAdmissionProbability?: number;

  @IsOptional()
  @IsString()
  majorGroup?: string;

  @IsOptional()
  @IsString()
  majorGroupName?: string;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  majorGroupMajors?: string[];

  @IsOptional()
  @IsArray()
  majorDetails?: any[];

  @IsOptional()
  @IsString()
  majorDesc?: string;

  @IsOptional()
  @IsString()
  majorCategory?: string;

  @IsOptional()
  @IsString()
  majorDegree?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  averageSalary?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  employmentRate?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  postgradRate?: number;

  @IsOptional()
  @IsString()
  collegeDesc?: string;

  @IsOptional()
  @IsString()
  collegeCity?: string;

  @IsOptional()
  @IsString()
  collegeLevel?: string;

  @IsOptional()
  @IsString()
  collegeNature?: string;

  @IsOptional()
  @IsBoolean()
  is985?: boolean;

  @IsOptional()
  @IsBoolean()
  is211?: boolean;

  @IsOptional()
  @IsBoolean()
  isDoubleFirstClass?: boolean;

  @IsOptional()
  @IsString()
  rawBatchName?: string;

  @IsOptional()
  @IsString()
  batchCategory?: string;

  @IsOptional()
  @IsString()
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

export class ExpertChatDto {
  @IsNotEmpty({ message: '消息不能为空' })
  @IsString({ message: '消息必须为字符串' })
  @MaxLength(2000, { message: '消息长度不能超过2000字' })
  message!: string;

  @IsOptional()
  @IsString({ message: '会话ID必须为字符串' })
  sessionId?: string;

  @IsOptional()
  @IsObject({ message: '上下文必须为对象' })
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
    // Extended context
    hollandCode?: string;
    familyCondition?: string;
    targetMajors?: string[];
    regionPreference?: string[];
    reportMode?: string;  // 报告模式，用于对话上下文
    volunteerTableSummary?: string;  // 志愿表摘要
    volunteerTableContext?: string;
    referencedVolunteerContext?: string;
  };

  @IsOptional()
  @IsString()
  hollandCode?: string;

  @IsOptional()
  @IsObject()
  hollandScores?: Record<string, number>;

  @IsOptional()
  @IsObject()
  subjectScores?: Record<string, number>;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  heightCm?: number | null;

  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  hasColorBlindness?: boolean | null;

  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean()
  hasColorWeakness?: boolean | null;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  medicalRestrictionNotes?: string | null;

  // For continuing report-based conversations
  @IsOptional()
  @IsString()
  reportContent?: string;

  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ExpertChatRecommendationDto)
  recommendations?: ExpertChatRecommendationDto[];
}
