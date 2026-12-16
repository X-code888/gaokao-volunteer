import { IsIn, IsInt, IsOptional, IsString, Length, Matches, Min } from 'class-validator';
import { Type } from 'class-transformer';

export class SendSmsCodeDto {
  @IsString()
  @Matches(/^1[3-9]\d{9}$/)
  phone!: string;

  @IsString()
  @IsIn(['register', 'reset_password'])
  scene!: 'register' | 'reset_password';
}

export class ResetPasswordDto {
  @IsString()
  @Matches(/^1[3-9]\d{9}$/)
  phone!: string;

  @IsString()
  @Matches(/^\d{4,8}$/)
  smsCode!: string;

  @IsString()
  @Length(6, 80)
  password!: string;
}

export class AddVolunteerBlacklistDto {
  @IsString() @Length(1, 20) province!: string;
  @IsOptional() @IsString() @Length(0, 20) admissionCategory?: string;
  @IsString() @Length(1, 20) subjectType!: string;
  @IsOptional() @IsString() @Length(0, 20) applicationLevel?: string;
  @IsOptional() @IsString() @Length(0, 20) batchCategory?: string;
  @IsOptional() @IsString() @Length(0, 10) gender?: string;
  @IsString() @Length(1, 100) collegeName!: string;
  @IsOptional() @IsString() @Length(0, 100) majorName?: string;
  @IsOptional() @IsString() @Length(0, 50) majorGroup?: string;
  @IsOptional() @IsString() @Length(0, 100) groupName?: string;
  @IsOptional() majorGroupMajors?: string[];
  @IsOptional() @IsString() @Length(0, 300) reason?: string;
}
