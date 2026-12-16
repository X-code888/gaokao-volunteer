import { Body, Controller, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { CurrentUser, type JwtPayload } from '../../common/decorators/current-user.decorator';
import { RedeemCodeDto } from './dto/redeem-code.dto';
import { RedeemCodeService } from './redeem-code.service';

@UseGuards(JwtAuthGuard)
@Controller('api/redeem-codes')
export class RedeemCodeController {
  constructor(private readonly redeemCodeService: RedeemCodeService) {}

  @Post('redeem')
  async redeem(@CurrentUser() user: JwtPayload, @Body() dto: RedeemCodeDto) {
    const data = await this.redeemCodeService.redeem(user.id, dto);
    return { code: 0, message: 'redeemed', data };
  }
}
