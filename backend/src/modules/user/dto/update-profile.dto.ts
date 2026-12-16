import { IsBoolean, IsInt, IsObject, IsOptional, IsString, Length, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';

export class UpdateProfileDto {
  @IsOptional() @IsString() @Length(0, 50) nickname?: string;
  @IsOptional() @IsString() @Length(0, 200) avatar?: string;
  @IsOptional() @IsString() @Length(0, 20) province?: string;
  @IsOptional() @IsString() @Length(0, 20) admissionCategory?: string;
  @IsOptional() @IsString() @Length(0, 20) subjectType?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) rank?: number | null;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(750) score?: number | null;
  @IsOptional() @IsObject() subjectScores?: Record<string, number | null> | null;
  @IsOptional() @IsString() @Length(0, 10) gender?: string | null;
  @IsOptional() @Type(() => Number) @IsInt() @Min(100) @Max(230) heightCm?: number | null;
  @IsOptional() @Type(() => Boolean) @IsBoolean() hasColorBlindness?: boolean | null;
  @IsOptional() @Type(() => Boolean) @IsBoolean() hasColorWeakness?: boolean | null;
  @IsOptional() @IsString() @Length(0, 500) medicalRestrictionNotes?: string | null;
  @IsOptional() @IsString() @Length(0, 200) selectedSubjects?: string | null;
  @IsOptional() @IsString() @Length(0, 20) examMode?: string | null;
  @IsOptional() @IsString() @Length(0, 20) firstSubject?: string | null;
}
