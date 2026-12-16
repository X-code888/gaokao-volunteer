import { IsIn, IsInt, IsOptional, IsString, Length, Matches, Max, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { SensitiveOperationDto } from '../../payment/dto/admin-payment.dto';
export { GenerateRedeemCodesDto, RevokeRedeemCodeDto, UpdateRedeemCodeQuotaDto } from '../../redeem-code/dto/redeem-code.dto';

export class UpsertAgentDto extends SensitiveOperationDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) userId?: number;
  @IsOptional() @IsString() @Matches(/^1[3-9]\d{9}$|^[A-Za-z0-9_.@+-]{3,80}$/) userPhone?: string;
  @IsOptional() @IsString() @Matches(/^[A-Za-z0-9_-]{1,32}$/) code?: string;
  @IsString() @Length(1, 80) displayName!: string;
  @IsOptional() @IsString() @Length(0, 30) status?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(10000) rebatePercentBps?: number;
}

export class UpdateGlobalPricingDto extends SensitiveOperationDto {
  @Type(() => Number) @IsInt() @Min(1) defaultPriceCents!: number;
  @Type(() => Number) @IsInt() @Min(1) minPriceCents!: number;
}

export class GrantFreeAccessDto extends SensitiveOperationDto {
  @Type(() => Number) @IsInt() @Min(1) userId!: number;
  @IsOptional() @IsString() @Length(0, 40) scoreProfilePublicId?: string;
  @IsOptional() @IsString() @Length(0, 300) reason?: string;
}

export class ReviewRebateDto extends SensitiveOperationDto {
  @IsString() @IsIn(['approved', 'rejected', 'paid']) status!: 'approved' | 'rejected' | 'paid';
  @IsOptional() @IsString() @Length(0, 300) note?: string;
  @IsOptional() @IsString() @Length(0, 300) evidenceUrl?: string;
}

export class ManualLedgerEntryDto extends SensitiveOperationDto {
  @IsString() @IsIn(['credit', 'debit']) direction!: 'credit' | 'debit';
  @Type(() => Number) @IsInt() @Min(1) amountCents!: number;
  @IsString() @Length(1, 200) subject!: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) agentId?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) userId?: number;
  @IsOptional() @IsString() @Length(0, 64) orderNo?: string;
  @IsOptional() @IsString() @Length(0, 500) evidenceUrl?: string;
  @IsOptional() @IsString() @Length(0, 500) note?: string;
}
