import { IsOptional, IsString, IsInt, Min } from 'class-validator';
import { Type } from 'class-transformer';

export class QueryMajorDto {
  @IsOptional()
  @IsString({ message: '门类必须为字符串' })
  door?: string;

  @IsOptional()
  @IsString({ message: '专业类必须为字符串' })
  category?: string;

  @IsOptional()
  @IsString({ message: '关键词必须为字符串' })
  keyword?: string;

  @IsOptional()
  @IsString({ message: '层次必须为字符串' })
  level?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '页码必须为整数' })
  @Min(1, { message: '页码最小为1' })
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '每页数量必须为整数' })
  @Min(1, { message: '每页数量最小为1' })
  pageSize?: number;
}
