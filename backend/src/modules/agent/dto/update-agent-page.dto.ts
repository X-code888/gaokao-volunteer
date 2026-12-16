import { IsInt, IsOptional, IsString, Length, Min } from 'class-validator';
import { Type } from 'class-transformer';

export class UpdateAgentPageDto {
  @IsOptional() @IsString() @Length(1, 80) displayName?: string;
  @IsOptional() @IsString() @Length(0, 120) contactEmail?: string | null;
  @IsOptional() @IsString() @Length(0, 120) pageTitle?: string | null;
  @IsOptional() @IsString() @Length(0, 500) pageIntro?: string | null;
  @IsOptional() @IsString() @Length(0, 300) avatarUrl?: string | null;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) defaultPublicPriceCents?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(0) defaultExclusivePriceCents?: number | null;
}

export class CreateCustomerPriceDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) userId?: number;
  @IsOptional() @IsString() @Length(0, 20) customerPhone?: string;
  @IsOptional() @IsString() @Length(0, 120) customerEmail?: string;
  @Type(() => Number) @IsInt() @Min(1) priceCents!: number;
  @IsOptional() @IsString() @Length(0, 300) note?: string;
}
