import { IsInt, IsOptional, IsString, Length, Min } from 'class-validator';
import { Type } from 'class-transformer';

export class SensitiveOperationDto {
  @IsString()
  @Length(6, 200)
  operationPassword!: string;
}

export class ManualConfirmPaymentDto extends SensitiveOperationDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) paidAmountCents?: number;
  @IsOptional() @IsString() @Length(0, 120) providerTradeNo?: string;
  @IsOptional() @IsString() @Length(0, 300) note?: string;
}

export class RefundPaymentDto extends SensitiveOperationDto {
  @Type(() => Number) @IsInt() @Min(1) amountCents!: number;
  @IsOptional() @IsString() @Length(0, 300) reason?: string;
}

export class ConfirmRefundDto extends SensitiveOperationDto {
  @IsOptional() @IsString() @Length(0, 120) providerRefundNo?: string;
  @IsOptional() @IsString() @Length(0, 300) note?: string;
}

export class CorrectScoreProfileDto extends SensitiveOperationDto {
  @IsOptional() @IsString() @Length(1, 20) province?: string;
  @IsOptional() @IsString() @Length(1, 20) subjectType?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) score?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) rank?: number;
  @IsOptional() subjectScores?: Record<string, number>;
  @IsOptional() selectedSubjects?: string[];
  @IsOptional() @IsString() @Length(0, 300) note?: string;
}


export class RecordSupportResultDto extends SensitiveOperationDto {
  @IsString()
  @Length(1, 40)
  result!: string;

  @IsOptional()
  @IsString()
  @Length(0, 500)
  note?: string;
}
