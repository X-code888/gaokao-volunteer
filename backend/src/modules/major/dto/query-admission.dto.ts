import { IsOptional, IsString, IsInt, Min, Max } from 'class-validator';
import { Type } from 'class-transformer';

export class QueryAdmissionDto {
  @IsOptional()
  @IsString({ message: '省份必须为字符串' })
  province?: string;

  @IsOptional()
  @IsString({ message: '科类必须为字符串' })
  subjectType?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '年份必须为整数' })
  @Min(2020, { message: '年份不能早于2020' })
  @Max(2026, { message: '年份不能晚于2026' })
  year?: number;
}
