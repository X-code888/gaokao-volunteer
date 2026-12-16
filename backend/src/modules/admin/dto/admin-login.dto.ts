import { IsString, Length, Matches } from 'class-validator';

export class AdminLoginDto {
  @IsString()
  @Matches(/^1[3-9]\d{9}$|^[A-Za-z0-9_.@+-]{3,80}$/)
  phone!: string;

  @IsString()
  @Length(6, 80)
  password!: string;
}
