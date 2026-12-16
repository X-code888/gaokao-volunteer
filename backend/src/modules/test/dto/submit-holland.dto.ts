import {
  IsNotEmpty,
  IsArray,
  ValidateNested,
  IsInt,
  Min,
  Max,
  ArrayMinSize,
  ArrayMaxSize,
} from 'class-validator';
import { Type } from 'class-transformer';

export class HollandAnswerDto {
  @IsNotEmpty({ message: '题目ID不能为空' })
  @IsInt({ message: '题目ID必须为整数' })
  questionId!: number;

  @IsNotEmpty({ message: '评分不能为空' })
  @IsInt({ message: '评分必须为整数' })
  @Min(1, { message: '评分最小为1' })
  @Max(5, { message: '评分最大为5' })
  score!: number;
}

export class SubmitHollandDto {
  @IsNotEmpty({ message: '答案不能为空' })
  @IsArray({ message: '答案必须为数组' })
  @ArrayMinSize(60, { message: '答案数量不能少于60个' })
  @ArrayMaxSize(60, { message: '答案数量不能多于60个' })
  @ValidateNested({ each: true })
  @Type(() => HollandAnswerDto)
  answers!: HollandAnswerDto[];
}
