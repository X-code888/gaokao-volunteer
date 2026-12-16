import { IsNotEmpty, IsString, IsInt, Min, Max, IsOptional, IsBoolean, IsNumber, IsArray, IsIn, Validate, registerDecorator, ValidationOptions, ValidationArguments, IsObject, ValidateIf, Length } from 'class-validator';
import { Type } from 'class-transformer';

/**
 * 自定义验证：rank 和 score 至少提供一个
 */
function AtLeastOneField(validationOptions?: ValidationOptions) {
  return function (object: Object, propertyName: string) {
    registerDecorator({
      name: 'atLeastOneField',
      target: object.constructor,
      propertyName,
      options: validationOptions,
      validator: {
        validate(_value: any, args: ValidationArguments) {
          const obj = args.object as any;
          return obj.rank != null || obj.score != null;
        },
        defaultMessage() {
          return '位次(rank)和分数(score)至少提供一个';
        },
      },
    });
  };
}

export class GenerateRecommendDto {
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

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: '位次必须为整数' })
  @Min(1, { message: '位次最小为1' })
  rank?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: '分数必须为数字' })
  score?: number;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'scoreRange必须为数字' })
  @Min(10, { message: 'scoreRange最小为10' })
  @Max(100, { message: 'scoreRange最大为100' })
  scoreRange?: number = 30; // 分数搜索范围（±分），默认30

  @IsOptional()
  @IsArray({ message: 'userSubjects必须为数组' })
  @IsString({ each: true, message: '选科项必须为字符串' })
  userSubjects?: string[]; // 用户选科列表，如 ["物理", "化学", "生物"]

  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean({ message: 'useHolland必须为布尔值' })
  useHolland?: boolean;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({}, { message: 'limit必须为数字' })
  @Min(0, { message: 'limit最小为0，0表示不限' })
  limit?: number; // 不传默认每个分区2000条；传0表示不限；传正数时按每个分区截断

  // ---- 用户偏好参数 ----

  @IsOptional()
  @IsArray({ message: 'regionPreference必须为数组' })
  @IsString({ each: true, message: '地域项必须为字符串' })
  regionPreference?: string[]; // 地域偏好：['华东','北京','上海']

  @IsOptional()
  @IsString({ message: 'regionPreferenceMode必须为字符串' })
  @IsIn(['soft', 'hard'], { message: 'regionPreferenceMode必须是soft或hard' })
  regionPreferenceMode?: 'soft' | 'hard'; // soft=优先排序，hard=硬过滤

  @IsOptional()
  @IsArray({ message: 'collegePreference必须为数组' })
  @IsString({ each: true, message: '院校倾向项必须为字符串' })
  collegePreference?: string[]; // 院校倾向：['985','211','双一流','一本','公办']

  @IsOptional()
  @IsString({ message: 'tuitionPreference必须为字符串' })
  tuitionPreference?: string; // 学费倾向：不限/8千以内/3万以内

  @IsOptional()
  @IsArray({ message: 'targetMajors必须为数组' })
  @IsString({ each: true, message: '目标专业项必须为字符串' })
  targetMajors?: string[]; // 目标专业硬筛选列表，支持收紧的相关匹配

  @IsOptional()
  @IsString({ message: 'priorityStrategy必须为字符串' })
  priorityStrategy?: string; // 优先策略：院校优先/专业优先

  @IsOptional()
  @Type(() => Boolean)
  @IsBoolean({ message: 'requirePostgrad必须为布尔值' })
  requirePostgrad?: boolean; // 只看有保研率或保研资格的院校

  @IsOptional()
  @IsString({ message: 'sortStrategy必须为字符串' })
  sortStrategy?: string; // 排序策略：rank/employment/comprehensive

  @IsOptional()
  @IsString({ message: 'applicationLevel必须为字符串' })
  @IsIn(['本科', '专科', '全部'], { message: 'applicationLevel必须是本科、专科或全部' })
  applicationLevel?: string; // 报考层次：本科/专科/全部

  @IsOptional()
  @IsString({ message: 'batchCategory必须为字符串' })
  @IsIn(['regular', 'early', 'special', 'junior', 'art_sports', 'other', 'unknown', 'all'], { message: 'batchCategory无效' })
  batchCategory?: string;

  @IsOptional()
  @IsString({ message: 'rawBatchName必须为字符串' })
  @Length(0, 100, { message: 'rawBatchName最大100字' })
  rawBatchName?: string;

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

  @IsOptional()
  @IsObject({ message: 'subjectScores必须为对象' })
  subjectScores?: Record<string, number | null>;

  @Validate(AtLeastOneField, { message: '位次(rank)和分数(score)至少提供一个' })
  _atLeastOne!: string;
}
