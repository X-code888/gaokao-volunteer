import { IsArray, IsInt, IsObject, IsOptional, IsString, Length, Matches, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';

export class CreatePaymentDto {
  @IsOptional() @IsString() @Length(1, 20) province?: string;
  @IsOptional() @IsString() @Length(1, 20) subjectType?: string;
  @IsOptional() @IsString() @Length(0, 20) examMode?: string | null;
  @IsOptional() @IsString() @Length(0, 20) firstSubject?: string | null;
  @IsOptional() @IsArray() @IsString({ each: true }) selectedSubjects?: string[] | string | null;
  @IsOptional() @IsArray() @IsString({ each: true }) userSubjects?: string[] | null;
  @IsOptional() @IsObject() subjectScores?: Record<string, number> | null;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(750) score?: number | null;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) rank?: number | null;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{1,32}$/)
  agentCode?: string;
}
