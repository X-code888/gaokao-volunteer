import { IsOptional, IsString, IsBoolean, IsInt, Min, Max } from 'class-validator';
import { Type } from 'class-transformer';

export class QueryCollegeDto {
  @IsOptional()
  @IsString({ message: '省份必须为字符串' })
  province?: string;

  @IsOptional()
  @IsString({ message: '层次必须为字符串' })
  level?: string;

  @IsOptional()
  @IsString({ message: '类型必须为字符串' })
  type?: string;

  @IsOptional()
  @IsString({ message: '关键词必须为字符串' })
  keyword?: string;

  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean({ message: 'is985必须为布尔值' })
  is985?: boolean;

  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean({ message: 'is211必须为布尔值' })
  is211?: boolean;

  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean({ message: 'isDoubleFirstClass必须为布尔值' })
  isDoubleFirstClass?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '页码必须为整数' })
  @Min(1, { message: '页码最小为1' })
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '每页数量必须为整数' })
  @Min(1, { message: '每页数量最小为1' })
  @Max(100, { message: '每页数量最大为100' })
  pageSize?: number;
}
