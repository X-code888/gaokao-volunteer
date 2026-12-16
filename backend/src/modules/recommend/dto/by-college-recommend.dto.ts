import { IsNotEmpty, IsString, IsInt, Min, Max, IsOptional, IsIn, IsBoolean, ValidateIf, Length } from 'class-validator';
import { Type } from 'class-transformer';

export class ByCollegeRecommendDto {
  @IsNotEmpty({ message: '省份不能为空' })
  @IsString({ message: '省份必须为字符串' })
  province!: string;

  @IsNotEmpty({ message: '科类不能为空' })
  @IsString({ message: '科类必须为字符串' })
  subjectType!: string;

  @IsOptional()
  @IsString({ message: 'admissionCategory必须为字符串' })
  @IsIn(['普通类', '艺术类', '体育类', '民族类', '三校生', '其他'], { message: 'admissionCategory必须是普通类、艺术类、体育类、民族类、三校生或其他' })
  admissionCategory?: string; // 报考类别：普通类/艺术类/体育类等

  @IsNotEmpty({ message: '位次不能为空' })
  @Type(() => Number)
  @IsInt({ message: '位次必须为整数' })
  @Min(1, { message: '位次最小为1' })
  rank!: number;

  @IsNotEmpty({ message: '院校名称不能为空' })
  @IsString({ message: '院校名称必须为字符串' })
  collegeName!: string;

  @IsOptional()
  @IsString({ message: 'applicationLevel必须为字符串' })
  @IsIn(['本科', '专科', '全部'], { message: 'applicationLevel必须是本科、专科或全部' })
  applicationLevel?: string; // 报考层次：本科/专科/全部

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
}
