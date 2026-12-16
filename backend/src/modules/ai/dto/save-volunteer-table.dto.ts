import { IsString, IsInt, IsOptional, IsObject, IsArray, Min, Max, IsIn, IsBoolean, ValidateIf, Length, IsNotEmpty } from 'class-validator';
import { Type } from 'class-transformer';

export class SaveVolunteerTableDto {
  @IsString()
  province: string;

  @IsString()
  @IsOptional()
  subjectType?: string;

  @IsString()
  @IsOptional()
  @IsIn(['普通类', '艺术类', '体育类', '民族类', '三校生', '其他'])
  admissionCategory?: string;

  @IsString()
  @IsOptional()
  @IsIn(['本科', '专科', '全部'])
  applicationLevel?: string;

  @IsString()
  @IsOptional()
  @IsIn(['regular', 'early', 'special', 'junior', 'art_sports', 'other', 'unknown', 'all'])
  batchCategory?: string;

  @IsString()
  @IsOptional()
  @IsIn(['男', '女'])
  gender?: string;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @Type(() => Number)
  @IsInt()
  @Min(100)
  @Max(230)
  heightCm?: number | null;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @Type(() => Boolean)
  @IsBoolean()
  hasColorBlindness?: boolean | null;

  @ValidateIf((_object, value) => value !== undefined && value !== null)
  @Type(() => Boolean)
  @IsBoolean()
  hasColorWeakness?: boolean | null;

  @IsString()
  @IsOptional()
  @Length(0, 500)
  medicalRestrictionNotes?: string | null;

  @IsInt()
  @Min(1)
  rank: number;

  @IsNotEmpty({ message: 'score is required' })
  @Type(() => Number)
  @IsInt()
  score: number;

  @IsObject()
  @IsOptional()
  subjectScores?: Record<string, number>;

  @IsObject()
  volunteerTable: any;

  @IsOptional()
  @IsString()
  reportMarkdown?: string;

  @IsOptional()
  @IsArray()
  reportSections?: any[];

  @IsOptional()
  @IsString()
  reportSnapshotSavedAt?: string;
}
