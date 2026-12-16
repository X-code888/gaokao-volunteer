import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser, type JwtPayload } from '../../common/decorators/current-user.decorator';
import { LockScoreProfileDto } from './dto/lock-score-profile.dto';
import { ScoreProfileService } from './score-profile.service';

@UseGuards(JwtAuthGuard)
@Controller('api/score-profiles')
export class ScoreProfileController {
  constructor(private readonly scoreProfileService: ScoreProfileService) {}
  @Post('lock') async lock(@CurrentUser() user: JwtPayload, @Body() dto: LockScoreProfileDto) { const result = await this.scoreProfileService.lockForUser(user.id, dto); return { code: 0, message: 'locked', data: result.profile }; }
  @Get('access') async access(@CurrentUser() user: JwtPayload) { const data = await this.scoreProfileService.getAccessSummary(user.id); return { code: 0, message: 'success', data }; }
}
