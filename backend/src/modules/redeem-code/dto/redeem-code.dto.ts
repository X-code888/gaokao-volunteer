import { Transform, Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Length, Max, Min } from 'class-validator';
import { LockScoreProfileDto } from '../../score-profile/dto/lock-score-profile.dto';
import { SensitiveOperationDto } from '../../payment/dto/admin-payment.dto';

export class RedeemCodeDto extends LockScoreProfileDto {
  @IsString()
  @Length(6, 80)
  code!: string;
}

export class GenerateRedeemCodesDto extends SensitiveOperationDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  count!: number;

  @IsOptional()
  @IsString()
  @Length(0, 300)
  note?: string;

  @IsOptional()
  @Transform(({ value }) => (value === null || value === '' ? null : Number(value)))
  @IsInt()
  @Min(0)
  @Max(999)
  volunteerTableQuotaTotal?: number | null;
}

export class RevokeRedeemCodeDto extends SensitiveOperationDto {
  @IsOptional()
  @IsString()
  @Length(0, 300)
  reason?: string;
}

export class UpdateRedeemCodeQuotaDto extends SensitiveOperationDto {
  @IsOptional()
  @Transform(({ value }) => (value === null || value === '' ? null : Number(value)))
  @IsInt()
  @Min(0)
  @Max(999)
  volunteerTableQuotaTotal?: number | null;

  @IsOptional()
  @IsString()
  @Length(0, 300)
  reason?: string;
}
