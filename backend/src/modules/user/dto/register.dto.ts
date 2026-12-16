import { Equals, IsOptional, IsString, Length, Matches } from 'class-validator';

export class RegisterDto {
  @IsString()
  @Matches(/^1[3-9]\d{9}$/)
  phone!: string;

  @IsString()
  @Length(6, 80)
  password!: string;

  @IsString()
  @Matches(/^\d{4,8}$/)
  smsCode!: string;

  @IsOptional()
  @IsString()
  @Length(0, 50)
  nickname?: string;

  @Equals(true, { message: '请先阅读并同意平台协议、隐私政策和 AI 免责声明' })
  termsAccepted!: boolean;

  @IsOptional()
  @IsString()
  @Length(1, 30)
  termsVersion?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{1,32}$/)
  agentCode?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{4,32}$/)
  inviteCode?: string;
}
