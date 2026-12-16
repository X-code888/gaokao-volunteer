import { Body, Controller, Delete, Get, Param, ParseIntPipe, Post, Put, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser, type JwtPayload } from '../../common/decorators/current-user.decorator';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';
import { UpdateProfileDto } from './dto/update-profile.dto';
import { AddVolunteerBlacklistDto, ResetPasswordDto, SendSmsCodeDto } from './dto/extra-user.dto';
import { UserService } from './user.service';

@Controller('api/user')
export class UserController {
  constructor(private readonly userService: UserService) {}

  @Post('sms/send-code')
  async sendSmsCode(@Body() dto: SendSmsCodeDto, @Req() req: any) {
    const data = await this.userService.sendSmsCode(dto.phone, dto.scene, this.getClientIp(req));
    return { code: 0, message: 'success', data };
  }

  @Post('register')
  async register(@Body() dto: RegisterDto, @Req() req: any) {
    const data = await this.userService.register(dto.phone, dto.password, dto.smsCode, dto.nickname, {
      termsAccepted: dto.termsAccepted,
      termsVersion: dto.termsVersion,
      agentCode: dto.agentCode,
      inviteCode: dto.inviteCode,
      ip: this.getClientIp(req),
      userAgent: req?.headers?.['user-agent'],
    });
    return { code: 0, message: 'registered', data };
  }

  @Post('login')
  async login(@Body() dto: LoginDto, @Req() req: any) {
    const data = await this.userService.login(dto.phone, dto.password, 'user', {
      agentCode: dto.agentCode,
      ip: this.getClientIp(req),
      userAgent: req?.headers?.['user-agent'],
    });
    return { code: 0, message: 'success', data };
  }

  @Post('password/reset')
  async resetPassword(@Body() dto: ResetPasswordDto, @Req() req: any) {
    const data = await this.userService.resetPassword(dto.phone, dto.smsCode, dto.password, this.getClientIp(req));
    return { code: 0, message: 'success', data };
  }

  @Get('profile')
  @UseGuards(JwtAuthGuard)
  async getProfile(@CurrentUser() user: JwtPayload) {
    const data = await this.userService.getProfile(user.id);
    return { code: 0, message: 'success', data };
  }

  @Get('invite-summary')
  @UseGuards(JwtAuthGuard)
  async getInviteSummary(@CurrentUser() user: JwtPayload, @Req() req: any) {
    const data = await this.userService.getInviteSummary(user.id, this.publicBaseUrl(req));
    return { code: 0, message: 'success', data };
  }

  @Put('profile')
  @UseGuards(JwtAuthGuard)
  async updateProfile(@CurrentUser() user: JwtPayload, @Body() dto: UpdateProfileDto) {
    const data = await this.userService.updateProfile(user.id, dto);
    return { code: 0, message: 'updated', data };
  }

  @Delete('profile/reset')
  @UseGuards(JwtAuthGuard)
  async resetProfile(@CurrentUser() user: JwtPayload) {
    const data = await this.userService.updateProfile(user.id, { province: null, admissionCategory: null, subjectType: null, rank: null, score: null, subjectScores: null, gender: null, heightCm: null, hasColorBlindness: null, hasColorWeakness: null, medicalRestrictionNotes: null, selectedSubjects: null, examMode: null, firstSubject: null });
    return { code: 0, message: 'reset', data };
  }

  @Get('volunteer-blacklist')
  @UseGuards(JwtAuthGuard)
  async getVolunteerBlacklist(@CurrentUser() user: JwtPayload) {
    const data = await this.userService.getVolunteerBlacklist(user.id);
    return { code: 0, message: 'success', data };
  }

  @Post('volunteer-blacklist')
  @UseGuards(JwtAuthGuard)
  async addVolunteerBlacklist(@CurrentUser() user: JwtPayload, @Body() dto: AddVolunteerBlacklistDto) {
    const data = await this.userService.addVolunteerBlacklist(user.id, dto);
    return { code: 0, message: 'created', data };
  }

  @Delete('volunteer-blacklist/:id')
  @UseGuards(JwtAuthGuard)
  async deleteVolunteerBlacklist(@CurrentUser() user: JwtPayload, @Param('id', ParseIntPipe) id: number) {
    await this.userService.deleteVolunteerBlacklist(user.id, id);
    return { code: 0, message: 'deleted', data: null };
  }

  private getClientIp(req: any): string {
    const forwarded = req?.headers?.['x-forwarded-for'];
    if (typeof forwarded === 'string' && forwarded.trim()) return forwarded.split(',')[0].trim();
    return req?.ip || req?.socket?.remoteAddress || 'unknown';
  }

  private publicBaseUrl(req: any): string {
    const configured = String(process.env.PUBLIC_BASE_URL || '').trim().replace(/\/$/, '');
    if (configured) return configured;
    const proto = String(req?.headers?.['x-forwarded-proto'] || req?.protocol || 'http').split(',')[0];
    const host = String(req?.headers?.host || 'localhost:5173');
    return `${proto}://${host}`;
  }
}
